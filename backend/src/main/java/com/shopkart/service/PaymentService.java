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
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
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
            throw new BadRequestException("Unauthorized access to order");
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
                log.error("Razorpay API order creation failed: {}", ex.getMessage());
                throw new BadRequestException("Payment gateway order creation failed: " + ex.getMessage());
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
        for (int attempt = 0; attempt < 5; attempt++) {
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
            throw new BadRequestException("Unauthorized access to order");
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
     * Enforces event-level idempotency via WebhookEvent ledger to prevent replay attacks.
     *
     * @param payload   raw JSON webhook payload
     * @param signature webhook HMAC signature
     * @return {@code true} if signature is valid and event was handled; {@code false} on signature mismatch
     */
    @Transactional
    public boolean processWebhook(String payload, String signature) {
        if (!verifyWebhookSignature(payload, signature)) {
            log.warn("Rejected webhook due to invalid or missing signature");
            return false;
        }

        try {
            JSONObject json = new JSONObject(payload);
            String event = json.optString("event", "");
            String eventId = json.optString("id", "");
            if (eventId.isBlank()) {
                // Fallback to deterministic hash of payload if event ID header/field is missing
                eventId = "WH_HASH_" + Integer.toHexString((payload + "_" + signature).hashCode());
            }

            // Deduplication check: if event was already processed, ignore safely
            if (webhookEventRepository != null && webhookEventRepository.existsByEventId(eventId)) {
                log.info("Duplicate webhook event ignored (idempotent): eventId={}", eventId);
                return true;
            }

            log.info("Processing verified Payment Gateway Webhook event: {} (id: {})", event, eventId);

            if ("payment.captured".equals(event) || "order.paid".equals(event)) {
                JSONObject payloadObj = json.optJSONObject("payload");
                if (payloadObj != null) {
                    JSONObject payment = payloadObj.optJSONObject("payment");
                    JSONObject entity = payment != null ? payment.optJSONObject("entity") : null;
                    if (entity != null) {
                        JSONObject notes = entity.optJSONObject("notes");
                        if (notes != null && notes.has("orderId")) {
                            Long orderId = Long.parseLong(String.valueOf(notes.get("orderId")).trim());
                            Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
                            if (order != null
                                    && order.getOrderStatus() != OrderStatus.CANCELLED
                                    && order.getPaymentStatus() != PaymentStatus.PAID
                                    && order.getPaymentStatus() != PaymentStatus.REFUNDED) {
                                String paymentId = entity.optString("id", "WEBHOOK_" + System.currentTimeMillis());
                                order.setPaymentStatus(PaymentStatus.PAID);
                                order.setOrderStatus(OrderStatus.CONFIRMED);
                                order.setPaymentTransactionId(paymentId);
                                order.setUpdatedAt(LocalDateTime.now());
                                orderRepository.save(order);

                                List<PaymentTransaction> pendingTxns =
                                        paymentTransactionRepository.findByOrderIdAndStatus(order.getId(), PaymentStatus.PENDING);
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
                        JSONObject notes = entity.optJSONObject("notes");
                        if (notes != null && notes.has("orderId")) {
                            Long orderId = Long.parseLong(String.valueOf(notes.get("orderId")).trim());
                            Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
                            if (order != null) {
                                handlePaymentFailure(order, "Payment failed via gateway webhook");
                            }
                        }
                    }
                }
            }

            // Record processed webhook event for idempotency ledger
            if (webhookEventRepository != null) {
                webhookEventRepository.save(new WebhookEvent(eventId, event, payload));
            }
        } catch (Exception e) {
            log.error("Failed to process verified webhook payload: {}", e.getMessage(), e);
            throw new RuntimeException("Webhook processing error: " + e.getMessage(), e);
        }
        return true;
    }

    /**
     * Handles payment failure by cancelling order, restoring inventory stock, marking transactions failed,
     * and writing an order tracking entry.
     */
    @Transactional
    public void handlePaymentFailure(Order order, String reason) {
        if (order == null || order.getOrderStatus() == OrderStatus.CANCELLED) {
            return;
        }

        // Restore inventory if stock was deducted and order was not paid
        if (order.getPaymentStatus() != PaymentStatus.PAID && inventoryService != null) {
            for (OrderItem item : order.getItems()) {
                if (item.getProduct() != null) {
                    inventoryService.restoreStock(item.getProduct().getId(), item.getQuantity());
                }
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
