package com.shopkart;

import com.shopkart.exception.BadRequestException;
import com.shopkart.dto.AddToCartRequest;
import com.shopkart.dto.CreateOrderRequest;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.PaymentIntentRequest;
import com.shopkart.dto.PaymentResponse;
import com.shopkart.dto.PaymentVerificationRequest;
import com.shopkart.entity.Address;
import com.shopkart.entity.Category;
import com.shopkart.entity.Order;
import com.shopkart.entity.OrderTracking;
import com.shopkart.entity.PaymentTransaction;
import com.shopkart.entity.Product;
import com.shopkart.entity.SubOrder;
import com.shopkart.entity.User;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.model.Role;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.CategoryRepository;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.OrderTrackingRepository;
import com.shopkart.repository.PaymentTransactionRepository;
import com.shopkart.repository.ProductRepository;
import com.shopkart.repository.SubOrderRepository;
import com.shopkart.repository.UserRepository;
import com.shopkart.service.CartService;
import com.shopkart.service.InventoryService;
import com.shopkart.service.OrderService;
import com.shopkart.service.PaymentService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class PaymentWorkflowIntegrationTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private PaymentService paymentService;

    @Autowired
    private PaymentTransactionRepository paymentTransactionRepository;

    @Autowired
    private OrderService orderService;

    @Autowired
    private CartService cartService;

    @Autowired
    private InventoryService inventoryService;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private SubOrderRepository subOrderRepository;

    @Autowired
    private OrderTrackingRepository orderTrackingRepository;

    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private AddressRepository addressRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    private User buyer;
    private User seller1;
    private User seller2;
    private Address address;
    private Category category;

    @BeforeEach
    void setUp() {
        buyer = userRepository.findByEmail("buyer@shopkart.com")
                .orElseGet(() -> userRepository.save(new User("Rahul Sharma", "buyer@shopkart.com", "pass123", Role.BUYER, "9876543210")));

        seller1 = userRepository.findByEmail("seller@shopkart.com")
                .orElseGet(() -> userRepository.save(new User("Tech Retail", "seller@shopkart.com", "pass123", Role.SELLER, "9876500002")));

        seller2 = userRepository.findByEmail("fashionhub@shopkart.com")
                .orElseGet(() -> userRepository.save(new User("Style Street", "fashionhub@shopkart.com", "pass123", Role.SELLER, "9876500003")));

        address = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(buyer.getId()).stream().findFirst()
                .orElseGet(() -> {
                    Address addr = new Address();
                    addr.setUser(buyer);
                    addr.setFullName("Rahul Sharma");
                    addr.setPhone("9876543210");
                    addr.setPincode("560103");
                    addr.setStreetAddress("Outer Ring Road, Bellandur");
                    addr.setCity("Bengaluru");
                    addr.setState("Karnataka");
                    addr.setDefault(true);
                    return addressRepository.save(addr);
                });

        category = categoryRepository.findAll().stream().findFirst().orElseGet(() ->
                categoryRepository.save(new Category("Electronics", "electronics-" + System.currentTimeMillis(), "Tech gear", "Laptop", "", 1))
        );

        cartService.clearCart(buyer.getId());
    }

    private Product createProduct(String title, BigDecimal price, int stock, User owner) {
        Product p = new Product();
        p.setTitle(title);
        p.setDescription("Test product description for " + title);
        p.setBrand("ShopKart Brand");
        p.setPrice(price);
        p.setOriginalPrice(price);
        p.setStock(stock);
        p.setCategory(category);
        p.setSeller(owner);
        return productRepository.saveAndFlush(p);
    }

    @Test
    @DisplayName("Test 1: Mocked sandbox payment intent creation")
    void testCreatePaymentIntentSandbox() {
        Product product = createProduct("Intent Test Item " + System.currentTimeMillis(), new BigDecimal("1200.00"), 10, seller1);
        cartService.addToCart(buyer.getId(), new AddToCartRequest(product.getId(), 1));
        OrderDto placedOrder = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "CARD"));

        // Call createPaymentIntent
        PaymentIntentRequest intentReq = new PaymentIntentRequest(placedOrder.getId());
        intentReq.setPaymentMethod("CARD");
        PaymentResponse response = paymentService.createPaymentIntent(buyer.getId(), intentReq);

        // Assert sandbox intent generation fields
        assertNotNull(response);
        assertEquals(placedOrder.getId(), response.getOrderId());
        assertEquals(placedOrder.getOrderNumber(), response.getOrderNumber());
        assertEquals(0, placedOrder.getFinalAmount().compareTo(response.getAmount()));
        assertEquals(PaymentStatus.PENDING, response.getStatus());

        assertNotNull(response.getTransactionId(), "Transaction ID must be generated");
        assertTrue(response.getTransactionId().startsWith("TXN_"), "Transaction ID must follow TXN_ prefix");

        assertNotNull(response.getClientSecret(), "Client secret must be generated for gateway init");
        assertTrue(response.getClientSecret().startsWith("sk_intent_"), "Client secret must follow sk_intent_ prefix");

        assertNotNull(response.getGatewayOrderId(), "Gateway order ID must be generated");
        assertTrue(response.getGatewayOrderId().startsWith("order_"), "Gateway order ID must follow order_ prefix");

        // Assert PENDING PaymentTransaction was persisted storing gatewayOrderId
        PaymentTransaction persistedTx = paymentTransactionRepository
                .findTopByOrderIdAndStatusOrderByCreatedAtDesc(placedOrder.getId(), PaymentStatus.PENDING)
                .orElseThrow();
        assertEquals(response.getGatewayOrderId(), persistedTx.getGatewayOrderId());
        assertEquals(response.getTransactionId(), persistedTx.getGatewayTransactionId());
        assertEquals(PaymentStatus.PENDING, persistedTx.getStatus());

        // Unauthorized access guard: another user cannot create intent for this order (403)
        assertThrows(AccessDeniedException.class, () -> {
            paymentService.createPaymentIntent(seller1.getId(), intentReq);
        });
    }

    @Test
    @DisplayName("Test 2: Payment verification success: Order to CONFIRMED, Payment to PAID, and SubOrders to CONFIRMED")
    void testPaymentVerificationSuccess() throws Exception {
        // Multi-seller cart: Product 1 from seller1, Product 2 from seller2
        Product p1 = createProduct("MultiSeller Tech " + System.currentTimeMillis(), new BigDecimal("800.00"), 10, seller1);
        Product p2 = createProduct("MultiSeller Fashion " + System.currentTimeMillis(), new BigDecimal("600.00"), 10, seller2);

        cartService.addToCart(buyer.getId(), new AddToCartRequest(p1.getId(), 1));
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p2.getId(), 1));

        OrderDto placedOrder = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "UPI"));
        assertEquals(OrderStatus.PLACED, placedOrder.getOrderStatus());
        assertEquals(PaymentStatus.PENDING, placedOrder.getPaymentStatus());

        // Verify initial sub-order packages are in PLACED state
        List<SubOrder> subOrdersPlaced = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(placedOrder.getId());
        assertEquals(2, subOrdersPlaced.size(), "Multi-seller order must generate 2 separate SubOrder packages");
        assertTrue(subOrdersPlaced.stream().allMatch(so -> so.getStatus() == OrderStatus.PLACED));

        // Create payment intent and compute HMAC-SHA256 over <gatewayOrderId>|<paymentId>
        PaymentResponse intent = paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(placedOrder.getId()));
        String txnId = "pay_VERIFY_OK_" + System.currentTimeMillis();
        PaymentVerificationRequest verifyReq = new PaymentVerificationRequest(placedOrder.getId(), txnId, true);
        verifyReq.setSignature(calculateHmac(intent.getGatewayOrderId() + "|" + txnId, TEST_KEY_SECRET));
        PaymentResponse response = paymentService.verifyPayment(buyer.getId(), verifyReq);

        // Assert payment response
        assertEquals(PaymentStatus.PAID, response.getStatus());
        assertEquals(txnId, response.getTransactionId());
        assertEquals(intent.getGatewayOrderId(), response.getGatewayOrderId());

        // Assert master order state in database
        Order updatedOrder = orderRepository.findById(placedOrder.getId()).orElseThrow();
        assertEquals(PaymentStatus.PAID, updatedOrder.getPaymentStatus(), "Order payment status must be PAID");
        assertEquals(OrderStatus.CONFIRMED, updatedOrder.getOrderStatus(), "Order status must be CONFIRMED");
        assertEquals(txnId, updatedOrder.getPaymentTransactionId());

        // Assert all vendor SubOrder packages transitioned to CONFIRMED
        List<SubOrder> subOrdersConfirmed = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(placedOrder.getId());
        assertEquals(2, subOrdersConfirmed.size());
        for (SubOrder so : subOrdersConfirmed) {
            assertEquals(OrderStatus.CONFIRMED, so.getStatus(),
                    "Vendor package " + so.getSubOrderNumber() + " must transition to CONFIRMED");
        }

        // Assert tracking event added
        List<OrderTracking> trackings = orderTrackingRepository.findByOrderIdOrderByTimestampAsc(placedOrder.getId());
        assertTrue(trackings.stream().anyMatch(t -> t.getStatus() == OrderStatus.CONFIRMED),
                "Order tracking must contain CONFIRMED milestone");

        // Double payment guard: Cannot re-pay or verify already paid order
        assertThrows(BadRequestException.class, () -> paymentService.verifyPayment(buyer.getId(), verifyReq));
    }

    @Test
    @DisplayName("Test 3: Remove client trust: requires signature, rejects internal-orderId signature, and ignores client success flag")
    void testVerifyPaymentRemovesClientTrust() throws Exception {
        Product product = createProduct("Client Trust Item " + System.currentTimeMillis(), new BigDecimal("999.00"), 10, seller1);
        cartService.addToCart(buyer.getId(), new AddToCartRequest(product.getId(), 1));
        OrderDto placedOrder = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "CARD"));

        PaymentResponse intent = paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(placedOrder.getId()));

        // 1. Missing signature with success=true MUST be rejected
        String paymentId = "pay_NO_SIG_" + System.currentTimeMillis();
        PaymentVerificationRequest missingSigReq = new PaymentVerificationRequest(placedOrder.getId(), paymentId, true);
        assertThrows(BadRequestException.class, () -> paymentService.verifyPayment(buyer.getId(), missingSigReq));

        // 2. Signature computed over internal order.getId() (instead of gatewayOrderId) MUST be rejected
        PaymentVerificationRequest wrongPayloadSigReq = new PaymentVerificationRequest(placedOrder.getId(), paymentId, true);
        wrongPayloadSigReq.setSignature(calculateHmac(placedOrder.getId() + "|" + paymentId, TEST_KEY_SECRET));
        assertThrows(BadRequestException.class, () -> paymentService.verifyPayment(buyer.getId(), wrongPayloadSigReq));

        Order stillPending = orderRepository.findById(placedOrder.getId()).orElseThrow();
        assertEquals(PaymentStatus.PENDING, stillPending.getPaymentStatus());
        assertEquals(OrderStatus.PLACED, stillPending.getOrderStatus());

        // 3. Valid HMAC over <gatewayOrderId>|<paymentId> succeeds EVEN IF client sets success=false (client flag ignored)
        String validPaymentId = "pay_VALID_IGNORE_FLAG_" + System.currentTimeMillis();
        PaymentVerificationRequest clientFalseWithValidSig = new PaymentVerificationRequest(placedOrder.getId(), validPaymentId, false);
        clientFalseWithValidSig.setSignature(calculateHmac(intent.getGatewayOrderId() + "|" + validPaymentId, TEST_KEY_SECRET));
        PaymentResponse res = paymentService.verifyPayment(buyer.getId(), clientFalseWithValidSig);

        assertEquals(PaymentStatus.PAID, res.getStatus());
        Order paidOrder = orderRepository.findById(placedOrder.getId()).orElseThrow();
        assertEquals(PaymentStatus.PAID, paidOrder.getPaymentStatus());
        assertEquals(OrderStatus.CONFIRMED, paidOrder.getOrderStatus());
    }

    @Test
    @DisplayName("Test 4: Order cancellation: verified inventory restoration (restoreStock) and refund status (REFUNDED)")
    void testOrderCancellationRestoresInventoryAndRefundsPayment() throws Exception {
        int initialStock = 15;
        int orderedQty = 4;
        Product product = createProduct("Cancellation Item " + System.currentTimeMillis(), new BigDecimal("1500.00"), initialStock, seller1);

        cartService.addToCart(buyer.getId(), new AddToCartRequest(product.getId(), orderedQty));
        OrderDto placedOrder = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "UPI"));

        // Verify stock is decremented to 11
        Product afterOrderProduct = productRepository.findById(product.getId()).orElseThrow();
        assertEquals(initialStock - orderedQty, afterOrderProduct.getStock(), "Stock must be 11 after order placement");

        // Pay for order using intent + valid HMAC signature
        PaymentResponse intent = paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(placedOrder.getId()));
        String txnId = "pay_PAID_BEFORE_CANCEL_" + System.currentTimeMillis();
        PaymentVerificationRequest verifyReq = new PaymentVerificationRequest(placedOrder.getId(), txnId, true);
        verifyReq.setSignature(calculateHmac(intent.getGatewayOrderId() + "|" + txnId, TEST_KEY_SECRET));
        paymentService.verifyPayment(buyer.getId(), verifyReq);

        Order paidOrder = orderRepository.findById(placedOrder.getId()).orElseThrow();
        assertEquals(PaymentStatus.PAID, paidOrder.getPaymentStatus());
        assertEquals(OrderStatus.CONFIRMED, paidOrder.getOrderStatus());

        // Cancel order as buyer
        OrderDto cancelledDto = orderService.cancelOrder(placedOrder.getId(), buyer.getId(), "Found lower price", false);

        // 1. Assert order status and payment status in DTO and Database
        assertEquals(OrderStatus.CANCELLED, cancelledDto.getOrderStatus());
        assertEquals(PaymentStatus.REFUNDED, cancelledDto.getPaymentStatus(), "Payment status must be updated to REFUNDED");

        Order dbOrder = orderRepository.findById(placedOrder.getId()).orElseThrow();
        assertEquals(OrderStatus.CANCELLED, dbOrder.getOrderStatus());
        assertEquals(PaymentStatus.REFUNDED, dbOrder.getPaymentStatus());
        assertEquals("Found lower price", dbOrder.getCancellationReason());

        // 2. CRITICAL: Assert inventory restoration in database
        Product restoredProduct = productRepository.findById(product.getId()).orElseThrow();
        assertEquals(initialStock, restoredProduct.getStock(), "CRITICAL: Product stock MUST be fully restored to initial value (15)!");

        // 3. Assert all SubOrders transitioned to CANCELLED
        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(placedOrder.getId());
        assertTrue(subOrders.stream().allMatch(so -> so.getStatus() == OrderStatus.CANCELLED),
                "All sub-order packages must transition to CANCELLED");

        // 4. Guards: Cannot pay or cancel already cancelled order
        assertThrows(BadRequestException.class, () ->
                paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(placedOrder.getId()))
        );
        assertThrows(BadRequestException.class, () ->
                orderService.cancelOrder(placedOrder.getId(), buyer.getId(), "Cancel again", false)
        );
    }

    // =========================================================================
    // Test Group: HMAC-SHA256 Signature Verification & Gateways
    // =========================================================================

    private static final String TEST_KEY_SECRET = "test_secret_shopkartSandbox2026";
    private static final String TEST_WEBHOOK_SECRET = "whsec_test_secret123";

    private String calculateHmac(String data, String secret) throws Exception {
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

    @Test
    @DisplayName("Test 5: verifyRazorpaySignature accepts valid HMAC-SHA256 signature")
    void testVerifyRazorpaySignature_Valid() throws Exception {
        String orderId = "order_rzp_123456";
        String paymentId = "pay_rzp_987654";
        String payload = orderId + "|" + paymentId;
        String validSignature = calculateHmac(payload, TEST_KEY_SECRET);

        assertTrue(paymentService.verifyRazorpaySignature(orderId, paymentId, validSignature));
    }

    @Test
    @DisplayName("Test 6: verifyRazorpaySignature rejects tampered signature")
    void testVerifyRazorpaySignature_TamperedSignature() throws Exception {
        String orderId = "order_rzp_123456";
        String paymentId = "pay_rzp_987654";
        String validSignature = calculateHmac(orderId + "|" + paymentId, TEST_KEY_SECRET);

        // Corrupt one character
        char corruptChar = validSignature.charAt(10) == 'a' ? 'b' : 'a';
        String tamperedSignature = validSignature.substring(0, 10) + corruptChar + validSignature.substring(11);

        assertFalse(paymentService.verifyRazorpaySignature(orderId, paymentId, tamperedSignature));
    }

    @Test
    @DisplayName("Test 7: verifyRazorpaySignature rejects forged payload (altered orderId or paymentId)")
    void testVerifyRazorpaySignature_ForgedPayload() throws Exception {
        String validSignature = calculateHmac("order_100|pay_200", TEST_KEY_SECRET);

        assertFalse(paymentService.verifyRazorpaySignature("order_999", "pay_200", validSignature));
        assertFalse(paymentService.verifyRazorpaySignature("order_100", "pay_888", validSignature));
    }

    @Test
    @DisplayName("Test 8: verifyRazorpaySignature rejects null, empty, and blank inputs")
    void testVerifyRazorpaySignature_NullAndEmptyInputs() throws Exception {
        String validSignature = calculateHmac("order_1|pay_1", TEST_KEY_SECRET);

        assertFalse(paymentService.verifyRazorpaySignature("order_1", "pay_1", null));
        assertFalse(paymentService.verifyRazorpaySignature("order_1", "pay_1", ""));
        assertFalse(paymentService.verifyRazorpaySignature("order_1", "pay_1", "   "));
        assertFalse(paymentService.verifyRazorpaySignature(null, "pay_1", validSignature));
        assertFalse(paymentService.verifyRazorpaySignature("   ", "pay_1", validSignature));
        assertFalse(paymentService.verifyRazorpaySignature("order_1", null, validSignature));
        assertFalse(paymentService.verifyRazorpaySignature("order_1", "   ", validSignature));
    }

    @Test
    @DisplayName("Test 9: verifyWebhookSignature accepts valid HMAC-SHA256 signature on JSON payload")
    void testVerifyWebhookSignature_Valid() throws Exception {
        String payload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_test123\"}}}}";
        String validSignature = calculateHmac(payload, TEST_WEBHOOK_SECRET);

        assertTrue(paymentService.verifyWebhookSignature(payload, validSignature));
    }

    @Test
    @DisplayName("Test 10: verifyWebhookSignature rejects tampered signature and forged payload")
    void testVerifyWebhookSignature_TamperedAndForged() throws Exception {
        String payload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_test123\"}}}}";
        String validSignature = calculateHmac(payload, TEST_WEBHOOK_SECRET);
        String tamperedSignature = validSignature.substring(0, validSignature.length() - 2) + "ff";

        assertFalse(paymentService.verifyWebhookSignature(payload, tamperedSignature));
        assertFalse(paymentService.verifyWebhookSignature(payload + " ", validSignature));
        assertFalse(paymentService.verifyWebhookSignature("{\"event\":\"payment.failed\"}", validSignature));
    }

    @Test
    @DisplayName("Test 11: verifyWebhookSignature rejects null, empty, and blank payloads and signatures")
    void testVerifyWebhookSignature_NullAndEmptyInputs() {
        assertFalse(paymentService.verifyWebhookSignature("payload", null));
        assertFalse(paymentService.verifyWebhookSignature("payload", ""));
        assertFalse(paymentService.verifyWebhookSignature("payload", "   "));
        assertFalse(paymentService.verifyWebhookSignature(null, "valid_sig"));
        assertFalse(paymentService.verifyWebhookSignature("", "valid_sig"));
        assertFalse(paymentService.verifyWebhookSignature("   ", "valid_sig"));
    }

    @Test
    @DisplayName("Test 12: verifyPayment with valid signature over <gatewayOrderId>|<paymentId> transitions order to PAID and CONFIRMED")
    void testVerifyPayment_ValidSignatureFlow() throws Exception {
        Product product = createProduct("Sig Item " + System.currentTimeMillis(), new BigDecimal("500.00"), 10, seller1);
        cartService.addToCart(buyer.getId(), new AddToCartRequest(product.getId(), 1));
        OrderDto order = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "CARD"));

        PaymentResponse intent = paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(order.getId()));
        String txnId = "pay_SIG_OK_" + System.currentTimeMillis();
        String validSignature = calculateHmac(intent.getGatewayOrderId() + "|" + txnId, TEST_KEY_SECRET);

        PaymentVerificationRequest req = new PaymentVerificationRequest(order.getId(), txnId, true);
        req.setSignature(validSignature);

        PaymentResponse res = paymentService.verifyPayment(buyer.getId(), req);
        assertEquals(PaymentStatus.PAID, res.getStatus());

        Order dbOrder = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(PaymentStatus.PAID, dbOrder.getPaymentStatus());
        assertEquals(OrderStatus.CONFIRMED, dbOrder.getOrderStatus());
    }

    @Test
    @DisplayName("Test 13: verifyPayment with tampered signature throws BadRequestException and leaves order PLACED/PENDING")
    void testVerifyPayment_TamperedSignatureRejection() throws Exception {
        Product product = createProduct("Tamper Item " + System.currentTimeMillis(), new BigDecimal("500.00"), 10, seller1);
        cartService.addToCart(buyer.getId(), new AddToCartRequest(product.getId(), 1));
        OrderDto order = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "CARD"));
        paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(order.getId()));

        String txnId = "pay_SIG_BAD_" + System.currentTimeMillis();
        PaymentVerificationRequest req = new PaymentVerificationRequest(order.getId(), txnId, true);
        req.setSignature("invalid_forged_signature_hex_value");

        assertThrows(BadRequestException.class, () -> paymentService.verifyPayment(buyer.getId(), req));

        Order dbOrder = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(PaymentStatus.PENDING, dbOrder.getPaymentStatus());
        assertEquals(OrderStatus.PLACED, dbOrder.getOrderStatus());
    }

    @Test
    @DisplayName("Test 14: Forged or missing webhook signature returns 401 and does NOT change order status")
    void testWebhook_ForgedAndMissingSignatureReturns401WithoutMutatingOrder() throws Exception {
        Product product = createProduct("Webhook Item " + System.currentTimeMillis(), new BigDecimal("700.00"), 10, seller1);
        cartService.addToCart(buyer.getId(), new AddToCartRequest(product.getId(), 1));
        OrderDto order = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "UPI"));

        long expectedPaise = order.getFinalAmount().multiply(new BigDecimal(100)).longValue();
        String payload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_forged_1\",\"amount\":"
                + expectedPaise + ",\"notes\":{\"orderId\":\"" + order.getId() + "\"}}}}}";

        // 1. Forged signature -> 401 Unauthorized, order untouched
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", "forged_signature_000000")
                        .content(payload))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.success").value(false));

        Order afterForged = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(OrderStatus.PLACED, afterForged.getOrderStatus());
        assertEquals(PaymentStatus.PENDING, afterForged.getPaymentStatus());

        // 2. Missing signature -> 401 Unauthorized, order untouched
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isUnauthorized());

        Order afterMissing = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(OrderStatus.PLACED, afterMissing.getOrderStatus());
        assertEquals(PaymentStatus.PENDING, afterMissing.getPaymentStatus());

        // 3. Forged signature with malformed JSON -> still returns 401 (verified BEFORE parsing!)
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", "bad_sig")
                        .content("{invalid-json"))
                .andExpect(status().isUnauthorized());

        // 4. Valid HMAC signature -> 200 OK and order transitions to PAID / CONFIRMED
        String validSig = calculateHmac(payload, TEST_WEBHOOK_SECRET);
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", validSig)
                        .content(payload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        Order afterValid = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(OrderStatus.CONFIRMED, afterValid.getOrderStatus());
        assertEquals(PaymentStatus.PAID, afterValid.getPaymentStatus());
    }

    @Test
    @DisplayName("Test 15: Verified webhook handles numeric orderId, updates PENDING PaymentTransaction, and ignores REFUNDED orders")
    void testWebhook_UpdatesPendingTxAndIgnoresRefundedOrder() throws Exception {
        Product product = createProduct("Webhook Tx Item " + System.currentTimeMillis(), new BigDecimal("700.00"), 10, seller1);
        cartService.addToCart(buyer.getId(), new AddToCartRequest(product.getId(), 1));
        OrderDto order = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "UPI"));
        paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(order.getId()));

        // Numeric orderId in webhook notes (e.g. {"orderId": 123})
        long expectedPaise = order.getFinalAmount().multiply(new BigDecimal(100)).longValue();
        String numericPayload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_wh_num_1\",\"amount\":"
                + expectedPaise + ",\"notes\":{\"orderId\":" + order.getId() + "}}}}}";
        String validSig = calculateHmac(numericPayload, TEST_WEBHOOK_SECRET);

        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", validSig)
                        .content(numericPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        Order confirmedOrder = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(OrderStatus.CONFIRMED, confirmedOrder.getOrderStatus());
        assertEquals(PaymentStatus.PAID, confirmedOrder.getPaymentStatus());

        List<PaymentTransaction> txns = paymentTransactionRepository.findByOrderId(order.getId());
        assertFalse(txns.isEmpty());
        assertTrue(txns.stream().allMatch(pt -> pt.getStatus() == PaymentStatus.PAID),
                "Pending PaymentTransaction must transition to PAID upon verified webhook confirmation");

        // Cancel & refund the order, then replay another webhook -> REFUNDED must NOT be overwritten to PAID
        orderService.cancelOrder(order.getId(), buyer.getId(), "Refunded", false);
        String replayPayload = "{\"event\":\"order.paid\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_wh_num_2\",\"amount\":"
                + expectedPaise + ",\"currency\":\"INR\",\"notes\":{\"orderId\":" + order.getId() + "}}}}}";
        String replaySig = calculateHmac(replayPayload, TEST_WEBHOOK_SECRET);
        assertTrue(paymentService.processWebhook(replayPayload, replaySig));

        Order afterReplay = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(OrderStatus.CANCELLED, afterReplay.getOrderStatus());
        assertEquals(PaymentStatus.REFUNDED, afterReplay.getPaymentStatus());
    }
}
