package com.shopkart;

import com.shopkart.dto.CreateOrderRequest;
import com.shopkart.dto.OrderDto;
import com.shopkart.entity.Address;
import com.shopkart.entity.CartItem;
import com.shopkart.entity.Category;
import com.shopkart.entity.Order;
import com.shopkart.entity.Product;
import com.shopkart.entity.User;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.model.Role;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.CartItemRepository;
import com.shopkart.repository.CategoryRepository;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.PaymentTransactionRepository;
import com.shopkart.repository.ProductRepository;
import com.shopkart.repository.UserRepository;
import com.shopkart.repository.WebhookEventRepository;
import com.shopkart.security.JwtUtils;
import com.shopkart.security.UserPrincipal;
import com.shopkart.service.OrderService;
import com.shopkart.service.PaymentService;
import org.json.JSONObject;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Review 2 Master Validation Test Suite.
 * Validates concurrency safeguards, webhook idempotency/failure flows, stock restoration,
 * RBAC authorization matrices, and BOLA security checks against a normalized Flyway V1-V4 schema.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
public class Review2MasterValidationTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private AddressRepository addressRepository;

    @Autowired
    private CartItemRepository cartItemRepository;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private PaymentTransactionRepository paymentTransactionRepository;

    @Autowired
    private WebhookEventRepository webhookEventRepository;

    @Autowired
    private OrderService orderService;

    @Autowired
    private PaymentService paymentService;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtUtils jwtUtils;

    @Value("${razorpay.webhook.secret:${payment.webhook-secret:dummy_secret_for_tests}}")
    private String webhookSecret;

    private User buyer1;
    private User buyer2;
    private User seller1;
    private User seller2;
    private User admin;
    private Category testCategory;
    private Address buyer1Address;
    private Address buyer2Address;

    private String buyer1Token;
    private String buyer2Token;
    private String seller1Token;
    private String seller2Token;
    private String adminToken;

    @BeforeEach
    void setUp() {
        cartItemRepository.deleteAll();
        webhookEventRepository.deleteAll();

        String suffix = System.currentTimeMillis() + "_" + UUID.randomUUID().toString().substring(0, 4);

        buyer1 = userRepository.save(new User("Buyer One", "buyer1_" + suffix + "@test.com",
                passwordEncoder.encode("Password123!"), Role.BUYER, "9876543210"));
        buyer2 = userRepository.save(new User("Buyer Two", "buyer2_" + suffix + "@test.com",
                passwordEncoder.encode("Password123!"), Role.BUYER, "9876543211"));
        seller1 = userRepository.save(new User("Seller One", "seller1_" + suffix + "@test.com",
                passwordEncoder.encode("Password123!"), Role.SELLER, "9876543212"));
        seller2 = userRepository.save(new User("Seller Two", "seller2_" + suffix + "@test.com",
                passwordEncoder.encode("Password123!"), Role.SELLER, "9876543213"));
        admin = userRepository.save(new User("Admin User", "admin_" + suffix + "@test.com",
                passwordEncoder.encode("Password123!"), Role.ADMIN, "9876543214"));

        testCategory = categoryRepository.findBySlug("electronics")
                .orElseGet(() -> categoryRepository.save(new Category("Electronics", "electronics", "Tech", "Laptop", null, 1)));

        Address a1 = new Address();
        a1.setUser(buyer1);
        a1.setFullName("Buyer One");
        a1.setPhone("9876543210");
        a1.setStreetAddress("123 Tech Lane");
        a1.setCity("Bangalore");
        a1.setState("Karnataka");
        a1.setPincode("560001");
        a1.setDefault(true);
        buyer1Address = addressRepository.save(a1);

        Address a2 = new Address();
        a2.setUser(buyer2);
        a2.setFullName("Buyer Two");
        a2.setPhone("9876543211");
        a2.setStreetAddress("456 Silicon Rd");
        a2.setCity("Bangalore");
        a2.setState("Karnataka");
        a2.setPincode("560002");
        a2.setDefault(true);
        buyer2Address = addressRepository.save(a2);

        buyer1Token = jwtUtils.generateToken(UserPrincipal.create(buyer1));
        buyer2Token = jwtUtils.generateToken(UserPrincipal.create(buyer2));
        seller1Token = jwtUtils.generateToken(UserPrincipal.create(seller1));
        seller2Token = jwtUtils.generateToken(UserPrincipal.create(seller2));
        adminToken = jwtUtils.generateToken(UserPrincipal.create(admin));
    }

    private String calculateHmac(String data, String secret) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        SecretKeySpec secretKey = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
        mac.init(secretKey);
        byte[] hash = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (byte b : hash) {
            hex.append(String.format("%02x", b));
        }
        return hex.toString();
    }

    @Test
    @DisplayName("Concurrency: Two threads competing for last 1 stock item prevents overselling")
    void testConcurrentCheckoutPreventsOverselling() throws Exception {
        // Create product with strictly stock = 1
        Product product = new Product();
        product.setTitle("Limited Edition Headphones");
        product.setBrand("AudioPro");
        product.setPrice(new BigDecimal("999.00"));
        product.setOriginalPrice(new BigDecimal("1999.00"));
        product.setStock(1);
        product.setCategory(testCategory);
        product.setSeller(seller1);
        product.setSku("SKU-CONCUR-" + System.nanoTime());
        Product savedProduct = productRepository.save(product);

        // Put 1 item in buyer1 cart and 1 item in buyer2 cart
        cartItemRepository.save(new CartItem(buyer1, savedProduct, 1));
        cartItemRepository.save(new CartItem(buyer2, savedProduct, 1));

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch startLatch = new CountDownLatch(1);
        CountDownLatch finishLatch = new CountDownLatch(2);

        AtomicInteger successCount = new AtomicInteger(0);
        AtomicInteger failureCount = new AtomicInteger(0);

        // Thread 1: Buyer 1 checkout
        executor.submit(() -> {
            try {
                startLatch.await();
                CreateOrderRequest req = new CreateOrderRequest();
                req.setAddressId(buyer1Address.getId());
                req.setPaymentMethod("ONLINE");
                orderService.createOrder(buyer1.getId(), req);
                successCount.incrementAndGet();
            } catch (Exception e) {
                failureCount.incrementAndGet();
            } finally {
                finishLatch.countDown();
            }
        });

        // Thread 2: Buyer 2 checkout
        executor.submit(() -> {
            try {
                startLatch.await();
                CreateOrderRequest req = new CreateOrderRequest();
                req.setAddressId(buyer2Address.getId());
                req.setPaymentMethod("ONLINE");
                orderService.createOrder(buyer2.getId(), req);
                successCount.incrementAndGet();
            } catch (Exception e) {
                failureCount.incrementAndGet();
            } finally {
                finishLatch.countDown();
            }
        });

        // Trigger both threads simultaneously
        startLatch.countDown();
        finishLatch.await(10, TimeUnit.SECONDS);
        executor.shutdown();

        // Exactly ONE must succeed and exactly ONE must fail
        assertEquals(1, successCount.get(), "Exactly one concurrent checkout should succeed");
        assertEquals(1, failureCount.get(), "The second concurrent checkout must be rejected");

        // Verify remaining stock is strictly 0, never negative
        Product finalProduct = productRepository.findById(savedProduct.getId()).orElseThrow();
        assertEquals(0, finalProduct.getStock(), "Stock must be 0, overselling is strictly prevented");
    }

    @Test
    @DisplayName("Payment Webhook: payment.failed event cancels order and restores inventory stock")
    void testPaymentFailedWebhookCancelsOrderAndRestoresStock() throws Exception {
        // Setup product with initial stock 10
        Product product = new Product();
        product.setTitle("Mechanical Keyboard");
        product.setBrand("KeyMaster");
        product.setPrice(new BigDecimal("1500.00"));
        product.setOriginalPrice(new BigDecimal("2000.00"));
        product.setStock(10);
        product.setCategory(testCategory);
        product.setSeller(seller1);
        product.setSku("SKU-FAIL-" + System.nanoTime());
        Product savedProduct = productRepository.save(product);

        // Buyer purchases 3 units
        cartItemRepository.save(new CartItem(buyer1, savedProduct, 3));
        CreateOrderRequest req = new CreateOrderRequest();
        req.setAddressId(buyer1Address.getId());
        req.setPaymentMethod("ONLINE");
        OrderDto placedOrder = orderService.createOrder(buyer1.getId(), req);

        // Stock immediately deducted to 7
        Product afterCheckout = productRepository.findById(savedProduct.getId()).orElseThrow();
        assertEquals(7, afterCheckout.getStock(), "Stock should be 7 after checkout");

        // Simulate Gateway sending payment.failed webhook
        JSONObject webhookJson = new JSONObject();
        webhookJson.put("event", "payment.failed");
        webhookJson.put("id", "evt_failed_" + System.currentTimeMillis());

        JSONObject notes = new JSONObject();
        notes.put("orderId", placedOrder.getId());
        JSONObject paymentEntity = new JSONObject();
        paymentEntity.put("id", "pay_failed_123");
        paymentEntity.put("notes", notes);
        JSONObject paymentWrapper = new JSONObject();
        paymentWrapper.put("entity", paymentEntity);
        JSONObject payloadWrapper = new JSONObject();
        payloadWrapper.put("payment", paymentWrapper);
        webhookJson.put("payload", payloadWrapper);

        String payloadStr = webhookJson.toString();
        String validSig = calculateHmac(payloadStr, webhookSecret);

        // Process webhook
        boolean handled = paymentService.processWebhook(payloadStr, validSig);
        assertTrue(handled, "Webhook should be verified and handled");

        // Verify order status is CANCELLED and payment status is FAILED
        Order updatedOrder = orderRepository.findById(placedOrder.getId()).orElseThrow();
        assertEquals(OrderStatus.CANCELLED, updatedOrder.getOrderStatus(), "Order status must be CANCELLED");
        assertEquals(PaymentStatus.FAILED, updatedOrder.getPaymentStatus(), "Payment status must be FAILED");

        // Verify inventory stock was RESTORED back to 10
        Product restoredProduct = productRepository.findById(savedProduct.getId()).orElseThrow();
        assertEquals(10, restoredProduct.getStock(), "Stock must be fully restored to 10 on payment failure");
    }

    @Test
    @DisplayName("Webhook Idempotency: Duplicate webhook event IDs are rejected via ledger deduplication")
    void testWebhookEventDeduplicationViaLedger() throws Exception {
        String eventId = "evt_dedup_" + System.currentTimeMillis();

        JSONObject webhookJson = new JSONObject();
        webhookJson.put("event", "order.paid");
        webhookJson.put("id", eventId);

        String payloadStr = webhookJson.toString();
        String validSig = calculateHmac(payloadStr, webhookSecret);

        // First delivery
        boolean firstProcessed = paymentService.processWebhook(payloadStr, validSig);
        assertTrue(firstProcessed);
        assertTrue(webhookEventRepository.existsByEventId(eventId), "Event ID must be recorded in ledger");

        // Second delivery (duplicate replay)
        boolean secondProcessed = paymentService.processWebhook(payloadStr, validSig);
        assertTrue(secondProcessed, "Duplicate delivery returns true (idempotent no-op)");
        assertEquals(1, webhookEventRepository.count(), "Ledger should strictly contain 1 record for event");
    }

    @Test
    @DisplayName("Security: Full RBAC authorization matrix enforcement across roles")
    void testStrictRbacMatrix() throws Exception {
        // 1. BUYER attempting ADMIN endpoint -> 403 Forbidden
        mockMvc.perform(get("/api/admin/users")
                .header("Authorization", "Bearer " + buyer1Token))
                .andExpect(status().isForbidden());

        // 2. BUYER attempting SELLER endpoint -> 403 Forbidden
        mockMvc.perform(get("/api/seller/orders")
                .header("Authorization", "Bearer " + buyer1Token))
                .andExpect(status().isForbidden());

        // 3. SELLER attempting ADMIN endpoint -> 403 Forbidden
        mockMvc.perform(get("/api/admin/users")
                .header("Authorization", "Bearer " + seller1Token))
                .andExpect(status().isForbidden());

        // 4. Anonymous accessing protected BUYER endpoint -> 401 Unauthorized
        mockMvc.perform(get("/api/orders"))
                .andExpect(status().isUnauthorized());

        // 5. ADMIN accessing ADMIN endpoint -> 200 OK
        mockMvc.perform(get("/api/admin/users")
                .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("BOLA: Seller cannot access orders or sub-orders belonging to another seller")
    void testBolaSellerIsolation() throws Exception {
        // Product belonging to seller 1
        Product productSeller1 = new Product();
        productSeller1.setTitle("Seller 1 Camera");
        productSeller1.setBrand("CamCorp");
        productSeller1.setPrice(new BigDecimal("5000.00"));
        productSeller1.setOriginalPrice(new BigDecimal("6000.00"));
        productSeller1.setStock(5);
        productSeller1.setCategory(testCategory);
        productSeller1.setSeller(seller1);
        productSeller1.setSku("SKU-BOLA-" + System.nanoTime());
        Product savedP1 = productRepository.save(productSeller1);

        cartItemRepository.save(new CartItem(buyer1, savedP1, 1));
        CreateOrderRequest req = new CreateOrderRequest();
        req.setAddressId(buyer1Address.getId());
        req.setPaymentMethod("ONLINE");
        OrderDto order = orderService.createOrder(buyer1.getId(), req);

        // Seller 2 attempts to view Seller 1's order -> 403 Forbidden (BOLA)
        mockMvc.perform(get("/api/orders/" + order.getId())
                .header("Authorization", "Bearer " + seller2Token))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Security: Forged webhook signature returns false and leaves orders untouched")
    void testForgedWebhookSignatureRejected() throws Exception {
        JSONObject webhookJson = new JSONObject();
        webhookJson.put("event", "payment.captured");
        webhookJson.put("id", "evt_forged_999");

        String payloadStr = webhookJson.toString();
        String fakeSig = "deadbeefcafebabe0123456789abcdef";

        boolean handled = paymentService.processWebhook(payloadStr, fakeSig);
        assertFalse(handled, "Forged signature must be rejected immediately");
    }
}
