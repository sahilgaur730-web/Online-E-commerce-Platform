package com.shopkart.service;

import com.razorpay.RazorpayClient;
import com.shopkart.dto.PaymentIntentRequest;
import com.shopkart.dto.PaymentResponse;
import com.shopkart.dto.PaymentVerificationRequest;
import com.shopkart.entity.Order;
import com.shopkart.entity.OrderItem;
import com.shopkart.entity.OrderTracking;
import com.shopkart.entity.PaymentTransaction;
import com.shopkart.entity.SubOrder;
import com.shopkart.entity.WebhookEvent;
import com.shopkart.exception.BadRequestException;
import com.shopkart.exception.ResourceNotFoundException;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.OrderTrackingRepository;
import com.shopkart.repository.PaymentTransactionRepository;
import com.shopkart.repository.SubOrderRepository;
import com.shopkart.repository.WebhookEventRepository;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

/**
 * Core payment processing service managing payment intents, server-verified transaction completion,
 * constant-time HMAC-SHA256 signature verification, and authenticated webhook ingestion.
 */
@Service
public class PaymentService {

    private static final Logger log = LoggerFactory.getLogger(PaymentService.class);

    private final OrderRepository orderRepository;
    private final OrderTrackingRepository orderTrackingRepository;
    private final SubOrderRepository subOrderRepository;
    private final NotificationService notificationService;
    private final AuditService auditService;
    private final PaymentTransactionRepository paymentTransactionRepository;
    private final IdempotencyService idempotencyService;
    private final Environment environment;
    private final PlatformTransactionManager transactionManager;
    private final WebhookEventRepository webhookEventRepository;
    private final InventoryService inventoryService;
    private final String ephemeralMockSecret = UUID.randomUUID().toString();

    @Value("${razorpay.key.id:${payment.sandbox-key:}}")
    private String razorpayKeyId;

    @Value("${razorpay.key.secret:${payment.sandbox-secret:}}")
    private String razorpayKeySecret;

    @Value("${razorpay.webhook.secret:${payment.webhook-secret:}}")
    private String razorpayWebhookSecret;

    @Value("${payment.mock-enabled:false}")
    private boolean mockEnabled;

    public PaymentService(
            OrderRepository orderRepository,
            OrderTrackingRepository orderTrackingRepository,
            SubOrderRepository subOrderRepository,
            NotificationService notificationService,
            AuditService auditService,
            PaymentTransactionRepository paymentTransactionRepository,
            IdempotencyService idempotencyService,
            Environment environment) {
        this(orderRepository, orderTrackingRepository, subOrderRepository, notificationService,
             auditService, paymentTransactionRepository, idempotencyService, environment, null, null, null);
    }

    public PaymentService(
            OrderRepository orderRepository,
            OrderTrackingRepository orderTrackingRepository,
            SubOrderRepository subOrderRepository,
            NotificationService notificationService,
            AuditService auditService,
            PaymentTransactionRepository paymentTransactionRepository,
            IdempotencyService idempotencyService,
            Environment environment,
            PlatformTransactionManager transactionManager) {
        this(orderRepository, orderTrackingRepository, subOrderRepository, notificationService,
             auditService, paymentTransactionRepository, idempotencyService, environment, transactionManager, null, null);
    }

    @Autowired
    public PaymentService(
            OrderRepository orderRepository,
            OrderTrackingRepository orderTrackingRepository,
            SubOrderRepository subOrderRepository,
            NotificationService notificationService,
            AuditService auditService,
            PaymentTransactionRepository paymentTransactionRepository,
            IdempotencyService idempotencyService,
            Environment environment,
            @Autowired(required = false) PlatformTransactionManager transactionManager,
            @Autowired(required = false) WebhookEventRepository webhookEventRepository,
            @Autowired(required = false) InventoryService inventoryService) {
        this.orderRepository = orderRepository;
        this.orderTrackingRepository = orderTrackingRepository;
        this.subOrderRepository = subOrderRepository;
        this.notificationService = notificationService;
        this.auditService = auditService;
        this.paymentTransactionRepository = paymentTransactionRepository;
        this.idempotencyService = idempotencyService;
        this.environment = environment;
        this.transactionManager = transactionManager;
        this.webhookEventRepository = webhookEventRepository;
        this.inventoryService = inventoryService;
    }

    /**
     * Mock mode is permitted ONLY when {@code payment.mock-enabled=true} AND the active profile
     * is {@code dev} or {@code test} (never {@code prod}).
     */
    public boolean isMockMode() {
        return mockEnabled
                && environment != null
                && environment.matchesProfiles("dev", "test")
                && !environment.matchesProfiles("prod");
    }

    private String getEffectiveSigningSecret() {
        if (razorpayKeySecret != null && !razorpayKeySecret.isBlank()) {
            return razorpayKeySecret;
        }
        if (isMockMode()) {
            return ephemeralMockSecret;
        }
        return null;
    }

    /**
     * Creates a payment intent and gateway order ID, persisting a {@code PENDING}
     * {@link PaymentTransaction} record bound to the gateway order ID.
     *
     * @param userId buyer user ID
     * @param req    payment intent request with target order ID
     * @return {@link PaymentResponse} with transaction and gateway identifiers
     */
    @Transactional
    public PaymentResponse createPaymentIntent(Long userId, PaymentIntentRequest req) {
        Order order = orderRepository.findById(req.getOrderId())
                .orElseThrow(() -> new ResourceNotFoundException("Order not found"));

        if (!order.getBuyer().getId().equals(userId)) {
            throw new AccessDeniedException("Unauthorized access to order");
        }

        if (order.getOrderStatus() == OrderStatus.CANCELLED) {
            throw new BadRequestException("Cannot pay for cancelled order");
        }

        if (order.getPaymentStatus() == PaymentStatus.PAID) {
            throw new BadRequestException("Order is already paid");
        }

        if (order.getPaymentStatus() == PaymentStatus.REFUNDED) {
            throw new BadRequestException("Order payment has already been refunded");
        }

        String transactionId = "TXN_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16).toUpperCase();
        String clientSecret = "sk_intent_" + UUID.randomUUID();
        String gatewayOrderId = null;

        boolean hasCredentials = razorpayKeyId != null && !razorpayKeyId.isBlank()
                && razorpayKeySecret != null && !razorpayKeySecret.isBlank();

        if (hasCredentials && !isMockMode()) {
            try {
                RazorpayClient client = new RazorpayClient(razorpayKeyId, razorpayKeySecret);
                JSONObject orderReq = new JSONObject();
                long amountPaise = order.getFinalAmount()
                        .multiply(new BigDecimal(100))
                        .setScale(0, RoundingMode.HALF_UP)
                        .longValue();
                orderReq.put("amount", amountPaise);
                orderReq.put("currency", "INR");
                orderReq.put("receipt", order.getOrderNumber());
                JSONObject notes = new JSONObject();
                notes.put("orderId", String.valueOf(order.getId()));
                notes.put("buyerEmail", order.getBuyer().getEmail());
                orderReq.put("notes", notes);

                com.razorpay.Order rzpOrder = client.orders.create(orderReq);
                if (rzpOrder != null && rzpOrder.has("id")) {
                    gatewayOrderId = rzpOrder.get("id");
                }
            } catch (Exception ex) {
                log.error("Razorpay API order creation failed: {}", ex.getMessage(), ex);
                throw new BadRequestException("Payment gateway order creation failed. Please try again later.");
            }
            if (gatewayOrderId == null || gatewayOrderId.isBlank()) {
                throw new BadRequestException("Payment gateway did not return a gateway order ID");
            }
        } else if (isMockMode()) {
            gatewayOrderId = "order_mock_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        }

        if (gatewayOrderId == null || gatewayOrderId.isBlank()) {
            throw new BadRequestException("Payment gateway credentials are not configured and mock mode is disabled");
        }

        String paymentMethod = (req.getPaymentMethod() != null && !req.getPaymentMethod().isBlank())
                ? req.getPaymentMethod().trim().toUpperCase()
                : order.getPaymentMethod();

        PaymentTransaction pendingTx = new PaymentTransaction();
        pendingTx.setOrderId(order.getId());
        pendingTx.setPaymentMethod(paymentMethod);
        pendingTx.setAmount(order.getFinalAmount());
        pendingTx.setCurrency("INR");
        pendingTx.setGatewayOrderId(gatewayOrderId);
        pendingTx.setGatewayTransactionId(transactionId);
        pendingTx.setStatus(PaymentStatus.PENDING);
        paymentTransactionRepository.save(pendingTx);

        PaymentResponse response = new PaymentResponse(
                transactionId,
                order.getId(),
                order.getOrderNumber(),
                order.getFinalAmount(),
                order.getPaymentStatus(),
                clientSecret,
                razorpayKeyId,
                gatewayOrderId
        );

        if (isMockMode()) {
            try {
                String secret = getEffectiveSigningSecret();
                if (secret != null && !secret.isBlank()) {
                    response.setMockSignature(calculateHmacSha256(gatewayOrderId + "|" + transactionId, secret));
                }
            } catch (Exception ex) {
                log.warn("Failed to compute mock signature: {}", ex.getMessage());
            }
        }

        return response;
    }

    /**
     * Verifies payment completion for an order.
     * Ignores the client-supplied {@code success} flag and requires a cryptographic HMAC-SHA256
     * signature over {@code "<gatewayOrderId>|<paymentId>"} validated against the persisted
     * {@code PENDING} {@link PaymentTransaction}'s gateway order ID using constant-time comparison.
     *
     * @param userId buyer user ID
     * @param req    verification payload containing order ID, payment/transaction ID, and signature
     * @return {@link PaymentResponse} with updated {@code PAID} status
     */
    public PaymentResponse verifyPayment(Long userId, PaymentVerificationRequest req) {
        String idemKey = req.getIdempotencyKey();
        boolean hasIdemKey = idemKey != null && !idemKey.isBlank();

        if (hasIdemKey) {
            Optional<PaymentResponse> existing = idempotencyService.getExistingPayment(userId, idemKey);
            if (existing.isPresent()) {
                log.info("Idempotent payment match found for user={} key=[{}], returning cached response",
                        userId, idemKey);
                return existing.get();
            }
        }

        if (TransactionSynchronizationManager.isActualTransactionActive() || transactionManager == null) {
            return executeVerifyPayment(userId, req);
        }

        try {
            TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
            return txTemplate.execute(status -> executeVerifyPayment(userId, req));
        } catch (DataIntegrityViolationException ex) {
            if (hasIdemKey) {
                Optional<PaymentResponse> raced = awaitExistingPayment(userId, idemKey);
                if (raced.isPresent()) {
                    log.info("Resolved concurrent idempotent payment race for user={} key=[{}]", userId, idemKey);
                    return raced.get();
                }
            }
            throw ex;
        }
    }

    private Optional<PaymentResponse> awaitExistingPayment(Long userId, String idemKey) {
        for (int attempt = 0; attempt < 20; attempt++) {
            Optional<PaymentResponse> existing = idempotencyService.getExistingPayment(userId, idemKey);
            if (existing.isPresent()) {
                return existing;
            }
            try {
                Thread.sleep(25);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        return idempotencyService.getExistingPayment(userId, idemKey);
    }

    private PaymentResponse executeVerifyPayment(Long userId, PaymentVerificationRequest req) {
        Order order = orderRepository.findByIdForUpdate(req.getOrderId())
                .orElseThrow(() -> new ResourceNotFoundException("Order not found"));

        if (req.getIdempotencyKey() != null && !req.getIdempotencyKey().isBlank()) {
            Optional<PaymentResponse> existing = idempotencyService.getExistingPayment(userId, req.getIdempotencyKey());
            if (existing.isPresent()) {
                log.info("Idempotent payment match found under lock for user={} key=[{}], returning cached response",
                        userId, req.getIdempotencyKey());
                return existing.get();
            }
        }

        if (!order.getBuyer().getId().equals(userId)) {
            throw new AccessDeniedException("Unauthorized access to order");
        }

        if (order.getOrderStatus() == OrderStatus.CANCELLED) {
            throw new BadRequestException("Cannot pay for cancelled order");
        }

        if (order.getPaymentStatus() == PaymentStatus.PAID) {
            throw new BadRequestException("Order is already paid");
        }

        if (order.getPaymentStatus() == PaymentStatus.REFUNDED) {
            throw new BadRequestException("Order payment has already been refunded");
        }

        if (req.getTransactionId() == null || req.getTransactionId().isBlank()) {
            throw new BadRequestException("Transaction ID is required");
        }

        if (req.getSignature() == null || req.getSignature().isBlank()) {
            throw new BadRequestException("Payment signature is required");
        }

        PaymentTransaction pendingTx;
        if (req.getGatewayOrderId() != null && !req.getGatewayOrderId().isBlank()) {
            pendingTx = paymentTransactionRepository
                    .findTopByOrderIdAndGatewayOrderIdAndStatusOrderByCreatedAtDescIdDesc(
                            order.getId(), req.getGatewayOrderId().trim(), PaymentStatus.PENDING)
                    .orElseThrow(() -> new BadRequestException("No matching pending payment intent found for order"));
        } else {
            pendingTx = paymentTransactionRepository
                    .findTopByOrderIdAndStatusOrderByCreatedAtDescIdDesc(order.getId(), PaymentStatus.PENDING)
                    .orElseThrow(() -> new BadRequestException("No pending payment intent found for order"));
        }

        String gatewayOrderId = pendingTx.getGatewayOrderId();
        if (gatewayOrderId == null || gatewayOrderId.isBlank()) {
            throw new BadRequestException("Pending payment transaction is missing gateway order ID");
        }

        String paymentId = req.getTransactionId().trim();
        String effectiveSecret = getEffectiveSigningSecret();
        if (!verifySignatureWithSecret(gatewayOrderId, paymentId, req.getSignature(), effectiveSecret)) {
            throw new BadRequestException("Invalid payment signature verification");
        }

        order.setPaymentStatus(PaymentStatus.PAID);
        order.setPaymentTransactionId(paymentId);
        if (req.getPaymentMethod() != null && !req.getPaymentMethod().isBlank()) {
            order.setPaymentMethod(req.getPaymentMethod().trim().toUpperCase());
        }
        if (order.getOrderStatus() == OrderStatus.PLACED) {
            order.setOrderStatus(OrderStatus.CONFIRMED);

            OrderTracking tracking = new OrderTracking(
                    order,
                    OrderStatus.CONFIRMED,
                    "Payment Received & Order Confirmed",
                    "Transaction " + paymentId + " verified successfully via Payment Gateway."
            );
            orderTrackingRepository.save(tracking);
        }

        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(order.getId());
        for (SubOrder so : subOrders) {
            if (so.getStatus() == OrderStatus.PLACED) {
                so.setStatus(OrderStatus.CONFIRMED);
                so.setUpdatedAt(LocalDateTime.now());
            }
        }
        if (!subOrders.isEmpty()) {
            subOrderRepository.saveAll(subOrders);
        }

        order.setUpdatedAt(LocalDateTime.now());
        Order saved = orderRepository.save(order);

        String scopedKey = (req.getIdempotencyKey() != null && !req.getIdempotencyKey().isBlank())
                ? userId + ":" + req.getIdempotencyKey().trim()
                : null;

        pendingTx.setStatus(PaymentStatus.PAID);
        pendingTx.setGatewayPaymentId(paymentId);
        pendingTx.setGatewayTransactionId(paymentId);
        pendingTx.setGatewaySignature(req.getSignature().trim());
        if (req.getPaymentMethod() != null && !req.getPaymentMethod().isBlank()) {
            pendingTx.setPaymentMethod(req.getPaymentMethod().trim().toUpperCase());
        }
        if (scopedKey != null && pendingTx.getIdempotencyKey() == null) {
            pendingTx.setIdempotencyKey(scopedKey);
        }
        pendingTx.setUpdatedAt(LocalDateTime.now());
        paymentTransactionRepository.save(pendingTx);

        notificationService.notifyUser(
                order.getBuyer(),
                "Payment Confirmed",
                "Your payment of ₹" + order.getFinalAmount() + " for order " + order.getOrderNumber() + " is successful.",
                "ORDER"
        );
        auditService.log("PAYMENT_SUCCESS", order.getBuyer().getEmail(),
                "Payment successful for order " + order.getOrderNumber() + ", Txn: " + paymentId,
                "ORDER", saved.getId());

        PaymentResponse response = new PaymentResponse(
                paymentId, saved.getId(), saved.getOrderNumber(),
                saved.getFinalAmount(), PaymentStatus.PAID, null, razorpayKeyId, gatewayOrderId);

        if (req.getIdempotencyKey() != null && !req.getIdempotencyKey().isBlank()) {
            idempotencyService.recordPayment(userId, req.getIdempotencyKey(), response);
        }
        return response;
    }

    /**
     * Cryptographically verifies the Razorpay payment callback signature using HMAC-SHA256
     * and constant-time comparison ({@link MessageDigest#isEqual(byte[], byte[])}).
     *
     * @param gatewayOrderId payment gateway order ID
     * @param paymentId      payment transaction identifier
     * @param signature      hex-encoded HMAC-SHA256 signature from gateway callback
     * @return true if calculated signature matches the provided signature
     */
    public boolean verifyRazorpaySignature(String gatewayOrderId, String paymentId, String signature) {
        return verifySignatureWithSecret(gatewayOrderId, paymentId, signature, razorpayKeySecret);
    }

    private boolean verifySignatureWithSecret(String gatewayOrderId, String paymentId, String signature, String secret) {
        if (gatewayOrderId == null || gatewayOrderId.isBlank()
                || paymentId == null || paymentId.isBlank()
                || signature == null || signature.isBlank()
                || secret == null || secret.isBlank()) {
            return false;
        }
        try {
            String payload = gatewayOrderId + "|" + paymentId;
            String expectedHex = calculateHmacSha256(payload, secret).toLowerCase(Locale.ROOT);
            String providedHex = signature.trim().toLowerCase(Locale.ROOT);
            return MessageDigest.isEqual(
                    expectedHex.getBytes(StandardCharsets.UTF_8),
                    providedHex.getBytes(StandardCharsets.UTF_8)
            );
        } catch (Exception ex) {
            log.error("Failed to verify Razorpay signature: {}", ex.getMessage());
            return false;
        }
    }

    /**
     * Verifies the authenticity of an incoming Razorpay webhook payload using HMAC-SHA256
     * and constant-time comparison ({@link MessageDigest#isEqual(byte[], byte[])}).
     *
     * @param payload   raw string payload received in webhook HTTP request body
     * @param signature value of the {@code X-Razorpay-Signature} HTTP header
     * @return true if calculated signature matches header value
     */
    public boolean verifyWebhookSignature(String payload, String signature) {
        if (payload == null || payload.isBlank()
                || signature == null || signature.isBlank()
                || razorpayWebhookSecret == null || razorpayWebhookSecret.isBlank()) {
            return false;
        }
        try {
            String expectedHex = calculateHmacSha256(payload, razorpayWebhookSecret).toLowerCase(Locale.ROOT);
            String providedHex = signature.trim().toLowerCase(Locale.ROOT);
            return MessageDigest.isEqual(
                    expectedHex.getBytes(StandardCharsets.UTF_8),
                    providedHex.getBytes(StandardCharsets.UTF_8)
            );
        } catch (Exception ex) {
            log.error("Failed to verify Webhook signature: {}", ex.getMessage());
            return false;
        }
    }

    private String calculateHmacSha256(String data, String secret) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        SecretKeySpec secretKey = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
        mac.init(secretKey);
        byte[] hash = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (byte b : hash) {
            String h = Integer.toHexString(0xff & b);
            if (h.length() == 1) {
                hex.append('0');
            }
            hex.append(h);
        }
        return hex.toString();
    }

    /**
     * Verifies the webhook signature BEFORE parsing the payload.
     * Rejects unverified or forged webhooks immediately without mutating any order state.
     * Enforces event-level idempotency via WebhookEvent ledger (including concurrent replay races)
     * and validates capture amount, currency, and gateway order binding.
     *
     * @param payload   raw JSON webhook payload
     * @param signature webhook HMAC signature
     * @return {@code true} if signature is valid and event was handled; {@code false} on signature mismatch
     */
    public boolean processWebhook(String payload, String signature) {
        if (!verifyWebhookSignature(payload, signature)) {
            log.warn("Rejected webhook due to invalid or missing signature");
            return false;
        }

        final JSONObject json;
        final String event;
        final String eventId;
        try {
            json = new JSONObject(payload);
            event = json.optString("event", "");
            String rawId = json.optString("id", "");
            if (rawId.isBlank()) {
                // Fallback to cryptographic SHA-256 digest of payload + signature if event ID field is missing
                eventId = "WH_HASH_" + calculateSha256Hex(payload + "_" + signature);
            } else {
                eventId = rawId;
            }
        } catch (Exception e) {
            log.error("Failed to process verified webhook payload: {}", e.getMessage(), e);
            throw new RuntimeException("Webhook processing error: " + e.getMessage(), e);
        }

        // Deduplication check: if event was already processed, ignore safely
        if (webhookEventRepository != null && webhookEventRepository.existsByEventId(eventId)) {
            log.info("Duplicate webhook event ignored (idempotent): eventId={}", eventId);
            return true;
        }

        if (!TransactionSynchronizationManager.isActualTransactionActive() && transactionManager != null) {
            try {
                TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
                return Boolean.TRUE.equals(txTemplate.execute(status ->
                        executeProcessWebhook(json, event, eventId, payload, signature, false)));
            } catch (DataIntegrityViolationException ex) {
                if (webhookEventRepository != null && awaitExistingWebhookEvent(eventId)) {
                    log.info("Concurrent duplicate webhook event resolved idempotently: eventId={}", eventId);
                    return true;
                }
                throw ex;
            }
        }

        return executeProcessWebhook(json, event, eventId, payload, signature, true);
    }

    private boolean executeProcessWebhook(
            JSONObject json,
            String event,
            String eventId,
            String payload,
            String signature,
            boolean isolateWebhookInsert) {
        try {
            if (webhookEventRepository != null && webhookEventRepository.existsByEventId(eventId)) {
                log.info("Duplicate webhook event ignored (idempotent): eventId={}", eventId);
                return true;
            }

            log.info("Processing verified Payment Gateway Webhook event: {} (id: {})", event, eventId);

            if ("payment.captured".equals(event) || "order.paid".equals(event)) {
                JSONObject payloadObj = json.optJSONObject("payload");
                if (payloadObj != null) {
                    JSONObject payment = payloadObj.optJSONObject("payment");
                    JSONObject paymentEntity = payment != null ? payment.optJSONObject("entity") : null;
                    JSONObject orderObj = "order.paid".equals(event) ? payloadObj.optJSONObject("order") : null;
                    JSONObject orderEntity = orderObj != null ? orderObj.optJSONObject("entity") : null;
                    JSONObject entity = paymentEntity != null ? paymentEntity : orderEntity;

                    if (entity != null) {
                        String paymentGatewayOrderId = (paymentEntity != null
                                && paymentEntity.has("order_id") && !paymentEntity.isNull("order_id"))
                                ? paymentEntity.optString("order_id", "").trim()
                                : null;
                        String orderEntityId = (orderEntity != null
                                && orderEntity.has("id") && !orderEntity.isNull("id"))
                                ? orderEntity.optString("id", "").trim()
                                : null;

                        if (paymentGatewayOrderId != null && !paymentGatewayOrderId.isBlank()
                                && orderEntityId != null && !orderEntityId.isBlank()
                                && !paymentGatewayOrderId.equals(orderEntityId)) {
                            throw new BadRequestException("Webhook payment order_id does not match order entity id");
                        }

                        String webhookGatewayOrderId = (paymentGatewayOrderId != null && !paymentGatewayOrderId.isBlank())
                                ? paymentGatewayOrderId
                                : orderEntityId;

                        Long orderId = resolveWebhookOrderId(paymentEntity, orderEntity, webhookGatewayOrderId);
                        if (orderId != null) {
                            Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
                            if (webhookEventRepository != null && webhookEventRepository.existsByEventId(eventId)) {
                                log.info("Duplicate webhook event ignored under lock (idempotent): eventId={}", eventId);
                                return true;
                            }
                            if (order != null
                                    && order.getOrderStatus() != OrderStatus.CANCELLED
                                    && order.getPaymentStatus() != PaymentStatus.PAID
                                    && order.getPaymentStatus() != PaymentStatus.REFUNDED) {

                                validateWebhookAmountAndCurrency(entity, order);

                                List<PaymentTransaction> orderTxns =
                                        paymentTransactionRepository.findByOrderId(order.getId());
                                validateWebhookGatewayOrderBinding(webhookGatewayOrderId, order, orderTxns);

                                String paymentId = resolveWebhookPaymentId(paymentEntity, orderEntity);
                                order.setPaymentStatus(PaymentStatus.PAID);
                                order.setOrderStatus(OrderStatus.CONFIRMED);
                                order.setPaymentTransactionId(paymentId);
                                order.setUpdatedAt(LocalDateTime.now());
                                orderRepository.save(order);

                                List<PaymentTransaction> pendingTxns = orderTxns.stream()
                                        .filter(pt -> pt.getStatus() == PaymentStatus.PENDING)
                                        .toList();
                                for (PaymentTransaction pt : pendingTxns) {
                                    pt.setStatus(PaymentStatus.PAID);
                                    pt.setGatewayPaymentId(paymentId);
                                    pt.setGatewaySignature(signature.trim());
                                    pt.setUpdatedAt(LocalDateTime.now());
                                }
                                if (!pendingTxns.isEmpty()) {
                                    paymentTransactionRepository.saveAll(pendingTxns);
                                }

                                List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(order.getId());
                                for (SubOrder so : subOrders) {
                                    if (so.getStatus() == OrderStatus.PLACED) {
                                        so.setStatus(OrderStatus.CONFIRMED);
                                        so.setUpdatedAt(LocalDateTime.now());
                                    }
                                }
                                if (!subOrders.isEmpty()) {
                                    subOrderRepository.saveAll(subOrders);
                                }

                                orderTrackingRepository.save(new OrderTracking(
                                        order,
                                        OrderStatus.CONFIRMED,
                                        "Payment Received & Order Confirmed",
                                        "Transaction " + paymentId + " confirmed via Gateway Webhook."
                                ));

                                log.info("Order {} confirmed via verified Webhook", order.getOrderNumber());
                            }
                        }
                    }
                }
            } else if ("payment.failed".equals(event)) {
                JSONObject payloadObj = json.optJSONObject("payload");
                if (payloadObj != null) {
                    JSONObject payment = payloadObj.optJSONObject("payment");
                    JSONObject entity = payment != null ? payment.optJSONObject("entity") : null;
                    if (entity != null) {
                        String failedGatewayOrderId = (entity.has("order_id") && !entity.isNull("order_id"))
                                ? entity.optString("order_id", "").trim()
                                : null;
                        Long orderId = resolveWebhookOrderId(entity, null, failedGatewayOrderId);
                        if (orderId != null) {
                            Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
                            if (webhookEventRepository != null && webhookEventRepository.existsByEventId(eventId)) {
                                log.info("Duplicate webhook failure event ignored under lock: eventId={}", eventId);
                                return true;
                            }
                            if (order != null
                                    && order.getOrderStatus() != OrderStatus.CANCELLED
                                    && order.getPaymentStatus() != PaymentStatus.PAID
                                    && order.getPaymentStatus() != PaymentStatus.REFUNDED) {
                                handlePaymentFailure(order, "Payment failed via gateway webhook");
                            } else if (order != null) {
                                log.info("Ignoring late payment.failed webhook for order {} in status {}/{}",
                                        order.getOrderNumber(), order.getOrderStatus(), order.getPaymentStatus());
                            }
                        }
                    }
                }
            }

            persistWebhookEvent(eventId, event, payload, isolateWebhookInsert);
        } catch (BadRequestException | DataIntegrityViolationException e) {
            throw e;
        } catch (Exception e) {
            log.error("Failed to process verified webhook payload: {}", e.getMessage(), e);
            throw new RuntimeException("Webhook processing error: " + e.getMessage(), e);
        }
        return true;
    }

    private Long resolveWebhookOrderId(JSONObject paymentEntity, JSONObject orderEntity, String webhookGatewayOrderId) {
        JSONObject paymentNotes = paymentEntity != null ? paymentEntity.optJSONObject("notes") : null;
        if (paymentNotes != null && paymentNotes.has("orderId") && !paymentNotes.isNull("orderId")) {
            return Long.parseLong(String.valueOf(paymentNotes.get("orderId")).trim());
        }
        JSONObject orderNotes = orderEntity != null ? orderEntity.optJSONObject("notes") : null;
        if (orderNotes != null && orderNotes.has("orderId") && !orderNotes.isNull("orderId")) {
            return Long.parseLong(String.valueOf(orderNotes.get("orderId")).trim());
        }
        if (webhookGatewayOrderId != null && !webhookGatewayOrderId.isBlank()) {
            return paymentTransactionRepository
                    .findTopByGatewayOrderIdOrderByCreatedAtDescIdDesc(webhookGatewayOrderId)
                    .map(PaymentTransaction::getOrderId)
                    .orElse(null);
        }
        return null;
    }

    private void validateWebhookAmountAndCurrency(JSONObject entity, Order order) {
        if (!entity.has("amount") || entity.isNull("amount")) {
            log.warn("Rejected webhook missing required amount for order {}", order.getOrderNumber());
            throw new BadRequestException("Webhook payment amount is required for order " + order.getOrderNumber());
        }
        long webhookAmountPaise = entity.optLong("amount", -1L);
        long expectedAmountPaise = order.getFinalAmount()
                .multiply(new BigDecimal(100))
                .setScale(0, RoundingMode.HALF_UP)
                .longValue();
        if (webhookAmountPaise <= 0 || webhookAmountPaise != expectedAmountPaise) {
            log.warn("Rejected webhook due to amount mismatch for order {}: expected {} paise, got {} paise",
                    order.getOrderNumber(), expectedAmountPaise, webhookAmountPaise);
            throw new BadRequestException("Webhook payment amount mismatch for order " + order.getOrderNumber());
        }

        String currency = entity.optString("currency", "INR").trim().toUpperCase(Locale.ROOT);
        if (!"INR".equals(currency)) {
            log.warn("Rejected webhook due to currency mismatch for order {}: got {}", order.getOrderNumber(), currency);
            throw new BadRequestException("Webhook payment currency mismatch for order " + order.getOrderNumber());
        }
    }

    private void validateWebhookGatewayOrderBinding(
            String webhookGatewayOrderId,
            Order order,
            List<PaymentTransaction> orderTxns) {
        String expectedCurrency = orderTxns.stream()
                .map(PaymentTransaction::getCurrency)
                .filter(c -> c != null && !c.isBlank())
                .findFirst()
                .orElse("INR");
        if (!"INR".equalsIgnoreCase(expectedCurrency)) {
            throw new BadRequestException("Unsupported transaction currency for order " + order.getOrderNumber());
        }

        if (webhookGatewayOrderId == null || webhookGatewayOrderId.isBlank()) {
            return;
        }
        List<String> expectedGatewayOrderIds = orderTxns.stream()
                .map(PaymentTransaction::getGatewayOrderId)
                .filter(id -> id != null && !id.isBlank())
                .toList();
        if (!expectedGatewayOrderIds.isEmpty() && !expectedGatewayOrderIds.contains(webhookGatewayOrderId)) {
            log.warn("Rejected webhook due to gateway order_id mismatch for order {}: got {}",
                    order.getOrderNumber(), webhookGatewayOrderId);
            throw new BadRequestException("Webhook gateway order_id mismatch for order " + order.getOrderNumber());
        }
        if (paymentTransactionRepository.existsByGatewayOrderIdAndOrderIdNot(webhookGatewayOrderId, order.getId())) {
            log.warn("Rejected webhook due to cross-order gateway order_id {} targeting order {}",
                    webhookGatewayOrderId, order.getOrderNumber());
            throw new BadRequestException("Webhook gateway order_id belongs to a different order");
        }
    }

    private static String resolveWebhookPaymentId(JSONObject paymentEntity, JSONObject orderEntity) {
        if (paymentEntity != null && paymentEntity.has("id") && !paymentEntity.isNull("id")) {
            String id = paymentEntity.optString("id", "").trim();
            if (!id.isBlank()) {
                return id;
            }
        }
        if (orderEntity != null && orderEntity.has("id") && !orderEntity.isNull("id")) {
            String orderId = orderEntity.optString("id", "").trim();
            if (!orderId.isBlank()) {
                return "WEBHOOK_" + orderId;
            }
        }
        return "WEBHOOK_" + System.currentTimeMillis();
    }

    private void persistWebhookEvent(String eventId, String event, String payload, boolean isolateWebhookInsert) {
        if (webhookEventRepository == null) {
            return;
        }
        if (!isolateWebhookInsert || transactionManager == null) {
            webhookEventRepository.saveAndFlush(new WebhookEvent(eventId, event, payload));
            return;
        }
        try {
            TransactionTemplate requiresNew = new TransactionTemplate(transactionManager);
            requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            requiresNew.executeWithoutResult(status ->
                    webhookEventRepository.saveAndFlush(new WebhookEvent(eventId, event, payload)));
        } catch (DataIntegrityViolationException ex) {
            if (awaitExistingWebhookEvent(eventId)) {
                log.info("Concurrent duplicate webhook event resolved in isolated insert: eventId={}", eventId);
                return;
            }
            throw ex;
        }
    }

    private boolean awaitExistingWebhookEvent(String eventId) {
        if (webhookEventRepository == null) {
            return false;
        }
        for (int attempt = 0; attempt < 20; attempt++) {
            if (webhookEventRepository.existsByEventId(eventId)) {
                return true;
            }
            try {
                Thread.sleep(25);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        return webhookEventRepository.existsByEventId(eventId);
    }

    private String calculateSha256Hex(String data) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(data.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(hash.length * 2);
        for (byte b : hash) {
            String h = Integer.toHexString(0xff & b);
            if (h.length() == 1) {
                hex.append('0');
            }
            hex.append(h);
        }
        return hex.toString();
    }

    /**
     * Handles payment failure by cancelling an unpaid order, restoring inventory stock in deterministic
     * product-ID order, marking pending transactions failed, and writing an order tracking entry.
     * Already-{@code PAID}, {@code REFUNDED}, or {@code CANCELLED} orders are never downgraded.
     *
     * @param order target order entity
     * @param reason human-readable failure reason
     */
    @Transactional
    public void handlePaymentFailure(Order order, String reason) {
        if (order == null
                || order.getOrderStatus() == OrderStatus.CANCELLED
                || order.getPaymentStatus() == PaymentStatus.PAID
                || order.getPaymentStatus() == PaymentStatus.REFUNDED) {
            return;
        }

        // Sort items by productId ASC so concurrent stock restorations never invert row-lock order
        if (inventoryService != null && order.getItems() != null) {
            List<OrderItem> sortedItems = order.getItems().stream()
                    .filter(item -> item.getProduct() != null && item.getProduct().getId() != null)
                    .sorted(Comparator.comparing(item -> item.getProduct().getId()))
                    .toList();
            for (OrderItem item : sortedItems) {
                inventoryService.restoreStock(item.getProduct().getId(), item.getQuantity());
            }
        }

        order.setPaymentStatus(PaymentStatus.FAILED);
        order.setOrderStatus(OrderStatus.CANCELLED);
        order.setCancellationReason(reason != null ? reason : "Payment failed");
        order.setUpdatedAt(LocalDateTime.now());
        Order saved = orderRepository.save(order);

        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(order.getId());
        for (SubOrder so : subOrders) {
            so.setStatus(OrderStatus.CANCELLED);
            so.setCancellationReason(reason != null ? reason : "Payment failed");
            so.setUpdatedAt(LocalDateTime.now());
        }
        if (!subOrders.isEmpty()) {
            subOrderRepository.saveAll(subOrders);
        }

        orderTrackingRepository.save(new OrderTracking(
                saved,
                OrderStatus.CANCELLED,
                "Order Cancelled - Payment Failed",
                reason != null ? reason : "Payment attempt failed or was declined by gateway."
        ));

        List<PaymentTransaction> pendingTxns =
                paymentTransactionRepository.findByOrderIdAndStatus(order.getId(), PaymentStatus.PENDING);
        for (PaymentTransaction pt : pendingTxns) {
            pt.setStatus(PaymentStatus.FAILED);
            pt.setUpdatedAt(LocalDateTime.now());
        }
        if (!pendingTxns.isEmpty()) {
            paymentTransactionRepository.saveAll(pendingTxns);
        }

        log.info("Order {} cancelled and stock restored due to payment failure", order.getOrderNumber());
    }
}
