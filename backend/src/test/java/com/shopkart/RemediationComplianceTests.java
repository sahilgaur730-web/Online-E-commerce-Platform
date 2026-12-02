package com.shopkart;

import com.shopkart.dto.AddToCartRequest;
import com.shopkart.dto.CreateOrderRequest;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.PaymentIntentRequest;
import com.shopkart.dto.PaymentResponse;
import com.shopkart.dto.PaymentVerificationRequest;
import com.shopkart.entity.Address;
import com.shopkart.entity.Category;
import com.shopkart.entity.Order;
import com.shopkart.entity.PaymentTransaction;
import com.shopkart.entity.Product;
import com.shopkart.entity.SubOrder;
import com.shopkart.entity.User;
import com.shopkart.exception.BadRequestException;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.model.Role;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.CategoryRepository;
import com.shopkart.repository.IdempotencyRecordRepository;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.PaymentTransactionRepository;
import com.shopkart.repository.ProductRepository;
import com.shopkart.repository.SubOrderRepository;
import com.shopkart.repository.UserRepository;
import com.shopkart.security.JwtUtils;
import com.shopkart.security.UserPrincipal;
import com.shopkart.service.CartService;
import com.shopkart.service.IdempotencyService;
import com.shopkart.service.OrderExpirationScheduler;
import com.shopkart.service.OrderService;
import com.shopkart.service.PaymentService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.NestedTestConfiguration;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.sql.DataSource;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class RemediationComplianceTests {

    private static final String TEST_KEY_SECRET = "test_secret_shopkartSandbox2026";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtUtils jwtUtils;

    @Autowired
    private OrderService orderService;

    @Autowired
    private OrderExpirationScheduler orderExpirationScheduler;

    @Autowired
    private PaymentService paymentService;

    @Autowired
    private IdempotencyService idempotencyService;

    @Autowired
    private CartService cartService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private AddressRepository addressRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private SubOrderRepository subOrderRepository;

    @Autowired
    private PaymentTransactionRepository paymentTransactionRepository;

    @Autowired
    private IdempotencyRecordRepository idempotencyRecordRepository;

    @Autowired
    private DataSource dataSource;

    private User buyer;
    private User buyer2;
    private User seller;
    private Address address;
    private Address address2;
    private Category category;

    @BeforeEach
    void setUp() {
        buyer = userRepository.findByEmail("buyer@shopkart.com")
                .orElseGet(() -> userRepository.save(new User("Buyer One", "buyer@shopkart.com", "pass123", Role.BUYER, "9876543210")));
        buyer2 = userRepository.findByEmail("buyer2_idem@shopkart.com")
                .orElseGet(() -> userRepository.save(new User("Buyer Two", "buyer2_idem@shopkart.com", "pass123", Role.BUYER, "9876543211")));
        seller = userRepository.findByEmail("seller@shopkart.com")
                .orElseGet(() -> userRepository.save(new User("Seller One", "seller@shopkart.com", "pass123", Role.SELLER, "9876500002")));

        address = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(buyer.getId()).stream().findFirst()
                .orElseGet(() -> createAddress(buyer));
        address2 = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(buyer2.getId()).stream().findFirst()
                .orElseGet(() -> createAddress(buyer2));

        category = categoryRepository.findAll().stream().findFirst().orElseGet(() ->
                categoryRepository.save(new Category("Electronics", "electronics-rem-" + System.currentTimeMillis(), "Tech", "Laptop", "", 1)));

        cartService.clearCart(buyer.getId());
        cartService.clearCart(buyer2.getId());
    }

    private Address createAddress(User u) {
        Address addr = new Address();
        addr.setUser(u);
        addr.setFullName(u.getName());
        addr.setPhone("9876543210");
        addr.setPincode("560103");
        addr.setStreetAddress("123 Main Street");
        addr.setCity("Bengaluru");
        addr.setState("Karnataka");
        addr.setDefault(true);
        return addressRepository.save(addr);
    }

    private Product createProduct(String title, BigDecimal price, int stock) {
        Product p = new Product();
        p.setTitle(title);
        p.setDescription("Remediation test product");
        p.setBrand("ShopKart");
        p.setPrice(price);
        p.setOriginalPrice(price);
        p.setStock(stock);
        p.setCategory(category);
        p.setSeller(seller);
        return productRepository.saveAndFlush(p);
    }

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
    @DisplayName("1. DB-backed IdempotencyService persists keys in idempotency_keys (Flyway V3) and scopes lookups by user")
    void testDbBackedIdempotencyAndUserScoping() throws Exception {
        // Verify Flyway V3 ran cleanly
        try (Connection conn = dataSource.getConnection();
             PreparedStatement stmt = conn.prepareStatement("SELECT \"version\", \"success\" FROM \"flyway_schema_history\" WHERE \"version\" = ?")) {
            stmt.setString(1, "3");
            try (ResultSet rs = stmt.executeQuery()) {
                assertTrue(rs.next(), "Flyway V3 migration must exist in flyway_schema_history");
                assertTrue(rs.getBoolean("success"));
            }
        }

        Product p = createProduct("Idem Product " + System.currentTimeMillis(), new BigDecimal("600.00"), 10);
        String sharedOrderKey = UUID.randomUUID().toString();
        String token1 = jwtUtils.generateToken(UserPrincipal.create(buyer));
        String token2 = jwtUtils.generateToken(UserPrincipal.create(buyer2));

        // User 1 places order with Idempotency-Key header
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 2));
        String body1 = "{\"addressId\":" + address.getId() + ",\"paymentMethod\":\"UPI\"}";
        mockMvc.perform(post("/api/orders")
                        .header("Authorization", "Bearer " + token1)
                        .header("Idempotency-Key", sharedOrderKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        assertEquals(8, productRepository.findById(p.getId()).orElseThrow().getStock());
        assertTrue(idempotencyRecordRepository.findByUserIdAndIdempotencyKey(buyer.getId(), sharedOrderKey).isPresent());

        // User 1 retries exact same Idempotency-Key -> returns cached order, NO double stock deduction
        mockMvc.perform(post("/api/orders")
                        .header("Authorization", "Bearer " + token1)
                        .header("Idempotency-Key", sharedOrderKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        assertEquals(8, productRepository.findById(p.getId()).orElseThrow().getStock(),
                "Duplicate order request with same idempotency key must not deduct stock twice");

        // User 2 uses the SAME raw Idempotency-Key string -> scoped per user, succeeds independently
        cartService.addToCart(buyer2.getId(), new AddToCartRequest(p.getId(), 1));
        String body2 = "{\"addressId\":" + address2.getId() + ",\"paymentMethod\":\"UPI\"}";
        mockMvc.perform(post("/api/orders")
                        .header("Authorization", "Bearer " + token2)
                        .header("X-Idempotency-Key", sharedOrderKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        assertEquals(7, productRepository.findById(p.getId()).orElseThrow().getStock());

        // Payment idempotency scoped by user
        OrderDto user1Order = idempotencyService.getExistingOrder(buyer.getId(), sharedOrderKey).orElseThrow();
        PaymentResponse intent1 = paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(user1Order.getId()));
        String payKey = UUID.randomUUID().toString();
        String payId = "pay_idem_" + System.currentTimeMillis();
        String sig = calculateHmac(intent1.getGatewayOrderId() + "|" + payId, TEST_KEY_SECRET);

        String verifyJson = String.format(
                "{\"orderId\":%d,\"transactionId\":\"%s\",\"signature\":\"%s\",\"gatewayOrderId\":\"%s\"}",
                user1Order.getId(), payId, sig, intent1.getGatewayOrderId());

        mockMvc.perform(post("/api/payments/verify")
                        .header("Authorization", "Bearer " + token1)
                        .header("Idempotency-Key", payKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyJson))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PAID"));

        // User 1 replay with same payKey returns cached PAID response instead of throwing "Order is already paid"
        mockMvc.perform(post("/api/payments/verify")
                        .header("Authorization", "Bearer " + token1)
                        .header("Idempotency-Key", payKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyJson))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PAID"));

        // User 2 MUST NOT see User 1's cached payment response
        assertEquals(Optional.empty(), idempotencyService.getExistingPayment(buyer2.getId(), payKey));

        // Same user cannot reuse an ORDER idempotency key for PAYMENT
        assertThrows(BadRequestException.class, () -> idempotencyService.getExistingPayment(buyer.getId(), sharedOrderKey));
    }

    @Test
    @DisplayName("2. @Scheduled order expiration cancels unpaid PENDING/FAILED non-COD orders after 15 minutes and restores stock")
    void testScheduledPendingOrderExpirationAndStockRestoration() {
        int initialStock = 10;
        Product p = createProduct("Expiry Item " + System.currentTimeMillis(), new BigDecimal("750.00"), initialStock);

        // Order A: Expired online order (created 20 minutes ago, PLACED + PENDING) -> MUST cancel & restore 3 units
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 3));
        OrderDto expiredOnlineOrderDto = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "UPI"));
        paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(expiredOnlineOrderDto.getId()));
        Order expiredOrder = orderRepository.findById(expiredOnlineOrderDto.getId()).orElseThrow();
        expiredOrder.setCreatedAt(LocalDateTime.now().minusMinutes(20));
        orderRepository.saveAndFlush(expiredOrder);

        // Order B: Fresh online order (created now, PLACED + PENDING) -> MUST NOT cancel
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 2));
        OrderDto freshOrderDto = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "CARD"));

        // Order C: Old COD order (created 20 minutes ago, PLACED + PENDING) -> MUST NOT cancel (COD is paid on delivery)
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto codOrderDto = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "COD"));
        Order codOrder = orderRepository.findById(codOrderDto.getId()).orElseThrow();
        codOrder.setCreatedAt(LocalDateTime.now().minusMinutes(20));
        orderRepository.saveAndFlush(codOrder);

        // Stock after 3 orders: 10 - 3 - 2 - 1 = 4
        assertEquals(4, productRepository.findById(p.getId()).orElseThrow().getStock());

        int cancelledCount = orderExpirationScheduler.cancelExpiredPendingOrders();
        assertTrue(cancelledCount >= 1, "At least the expired online order must be cancelled");

        // Verify Order A is CANCELLED, sub-orders CANCELLED, pending PaymentTransaction FAILED, and 3 stock restored (4 + 3 = 7)
        Order refreshedExpired = orderRepository.findById(expiredOnlineOrderDto.getId()).orElseThrow();
        assertEquals(OrderStatus.CANCELLED, refreshedExpired.getOrderStatus());
        List<SubOrder> expiredSubs = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(expiredOnlineOrderDto.getId());
        assertTrue(expiredSubs.stream().allMatch(so -> so.getStatus() == OrderStatus.CANCELLED));
        List<PaymentTransaction> txns = paymentTransactionRepository.findByOrderId(expiredOnlineOrderDto.getId());
        assertTrue(txns.stream().allMatch(pt -> pt.getStatus() == PaymentStatus.FAILED));
        assertEquals(7, productRepository.findById(p.getId()).orElseThrow().getStock());

        // Verify Order B (fresh) and Order C (COD) remain PLACED
        assertEquals(OrderStatus.PLACED, orderRepository.findById(freshOrderDto.getId()).orElseThrow().getOrderStatus());
        assertEquals(OrderStatus.PLACED, orderRepository.findById(codOrderDto.getId()).orElseThrow().getOrderStatus());
    }

    @Test
    @DisplayName("3. CORS restricts origins and permits Idempotency-Key & X-Idempotency-Key headers")
    void testCorsRestrictedOriginsAndIdempotencyHeaders() throws Exception {
        // Allowed origin succeeds and exposes Idempotency-Key & X-Idempotency-Key
        mockMvc.perform(options("/api/orders")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "Authorization, Content-Type, Idempotency-Key, X-Idempotency-Key"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"))
                .andExpect(header().string("Access-Control-Allow-Headers",
                        org.hamcrest.Matchers.allOf(
                                org.hamcrest.Matchers.containsString("Idempotency-Key"),
                                org.hamcrest.Matchers.containsString("X-Idempotency-Key")
                        )));

        // Disallowed origin does not receive Access-Control-Allow-Origin
        mockMvc.perform(options("/api/orders")
                        .header("Origin", "https://malicious-attacker.example.com")
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
    }

    @Test
    @DisplayName("4. application.yml imports optional .env and does not default active profile to dev")
    void testApplicationYmlDefaults() throws Exception {
        Path appYml = Path.of("src/main/resources/application.yml");
        if (!Files.exists(appYml)) {
            appYml = Path.of("backend/src/main/resources/application.yml");
        }
        String content = Files.readString(appYml);
        assertTrue(content.contains("optional:file:./.env[.properties]"),
                "application.yml must import optional:file:./.env[.properties]");
        assertFalse(content.contains("active: ${SPRING_PROFILES_ACTIVE:dev}"),
                "application.yml must NOT default spring.profiles.active to dev");
    }

    @Test
    @DisplayName("5. Mock mode in test profile generates mockSignature for dev/test checkout flow and verifies cleanly")
    void testMockModeEndToEndVerification() {
        assertTrue(paymentService.isMockMode(), "Mock mode should be active in test profile when payment.mock-enabled=true");
        Product p = createProduct("Mock Mode Item " + System.currentTimeMillis(), new BigDecimal("500.00"), 5);
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto order = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "UPI"));

        PaymentResponse intent = paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(order.getId()));
        assertNotNull(intent.getMockSignature(), "Mock signature must be provided in dev/test mock mode");

        PaymentVerificationRequest verifyReq = new PaymentVerificationRequest(order.getId(), intent.getTransactionId(), true);
        verifyReq.setGatewayOrderId(intent.getGatewayOrderId());
        verifyReq.setSignature(intent.getMockSignature());
        PaymentResponse verified = paymentService.verifyPayment(buyer.getId(), verifyReq);
        assertEquals(PaymentStatus.PAID, verified.getStatus());
    }

    @Test
    @DisplayName("6. Concurrent identical Idempotency-Key requests on createOrder & verifyPayment return cached response with zero duplicate execution")
    void testConcurrentSameIdempotencyKeyRaceSafety() throws Exception {
        Product p = createProduct("Race Idem Item " + System.currentTimeMillis(), new BigDecimal("600.00"), 10);
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 2));

        String orderKey = UUID.randomUUID().toString();
        String token = jwtUtils.generateToken(UserPrincipal.create(buyer));
        String orderBody = "{\"addressId\":" + address.getId() + ",\"paymentMethod\":\"UPI\"}";

        int threads = 4;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Callable<String>> orderTasks = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            orderTasks.add(() -> {
                ready.countDown();
                start.await(5, TimeUnit.SECONDS);
                MvcResult res = mockMvc.perform(post("/api/orders")
                                .header("Authorization", "Bearer " + token)
                                .header("Idempotency-Key", orderKey)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(orderBody))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.success").value(true))
                        .andReturn();
                return res.getResponse().getContentAsString();
            });
        }

        List<Future<String>> orderFutures = new ArrayList<>();
        for (Callable<String> task : orderTasks) {
            orderFutures.add(pool.submit(task));
        }
        assertTrue(ready.await(5, TimeUnit.SECONDS));
        start.countDown();

        Set<String> returnedOrderNumbers = new HashSet<>();
        for (Future<String> f : orderFutures) {
            String json = f.get(15, TimeUnit.SECONDS);
            org.json.JSONObject obj = new org.json.JSONObject(json);
            returnedOrderNumbers.add(obj.getJSONObject("data").getString("orderNumber"));
        }
        assertEquals(1, returnedOrderNumbers.size(), "All concurrent requests with same Idempotency-Key must return the exact same orderNumber");
        assertEquals(8, productRepository.findById(p.getId()).orElseThrow().getStock(),
                "Concurrent duplicate order requests must deduct stock exactly once");

        OrderDto createdOrder = idempotencyService.getExistingOrder(buyer.getId(), orderKey).orElseThrow();
        PaymentResponse intent = paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(createdOrder.getId()));
        String payKey = UUID.randomUUID().toString();
        String payId = "pay_race_" + System.currentTimeMillis();
        String sig = calculateHmac(intent.getGatewayOrderId() + "|" + payId, TEST_KEY_SECRET);
        String verifyBody = String.format(
                "{\"orderId\":%d,\"transactionId\":\"%s\",\"signature\":\"%s\",\"gatewayOrderId\":\"%s\"}",
                createdOrder.getId(), payId, sig, intent.getGatewayOrderId());

        CountDownLatch payReady = new CountDownLatch(threads);
        CountDownLatch payStart = new CountDownLatch(1);
        List<Future<String>> payFutures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            payFutures.add(pool.submit(() -> {
                payReady.countDown();
                payStart.await(5, TimeUnit.SECONDS);
                MvcResult res = mockMvc.perform(post("/api/payments/verify")
                                .header("Authorization", "Bearer " + token)
                                .header("Idempotency-Key", payKey)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(verifyBody))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.success").value(true))
                        .andExpect(jsonPath("$.data.status").value("PAID"))
                        .andReturn();
                return res.getResponse().getContentAsString();
            }));
        }
        assertTrue(payReady.await(5, TimeUnit.SECONDS));
        payStart.countDown();

        Set<String> returnedTxIds = new HashSet<>();
        for (Future<String> f : payFutures) {
            String json = f.get(15, TimeUnit.SECONDS);
            org.json.JSONObject obj = new org.json.JSONObject(json);
            returnedTxIds.add(obj.getJSONObject("data").getString("transactionId"));
        }
        pool.shutdown();

        assertEquals(1, returnedTxIds.size(), "All concurrent payment verify requests with same Idempotency-Key must return identical transactionId");
        assertTrue(Arrays.stream(IdempotencyService.class.getMethods())
                .noneMatch(m -> "acquireLock".equals(m.getName())),
                "Dead acquireLock method must be removed from IdempotencyService");
    }

    @Test
    @DisplayName("7. spring.config.import optional:file:.env[.properties] loads external .env properties cleanly")
    void testOptionalEnvFileImport() throws Exception {
        Path tempEnv = Files.createTempFile("shopkart-env-test", ".env");
        try {
            Files.writeString(tempEnv, "SHOPKART_ENV_IMPORT_CHECK=imported_ok_123\n");
            org.springframework.context.ConfigurableApplicationContext ctx =
                    new org.springframework.boot.builder.SpringApplicationBuilder(ShopkartBackendApplication.class)
                            .web(org.springframework.boot.WebApplicationType.NONE)
                            .profiles("test")
                            .properties("spring.config.import=optional:file:" + tempEnv.toAbsolutePath().toString().replace("\\", "/") + "[.properties]")
                            .run();
            try {
                assertEquals("imported_ok_123", ctx.getEnvironment().getProperty("SHOPKART_ENV_IMPORT_CHECK"));
            } finally {
                ctx.close();
            }
        } finally {
            Files.deleteIfExists(tempEnv);
        }
    }

    @Nested
    @NestedTestConfiguration(NestedTestConfiguration.EnclosingConfiguration.OVERRIDE)
    @SpringBootTest
    @ActiveProfiles("test")
    @TestPropertySource(properties = {
            "shopkart.orders.cleanup-interval-ms=100",
            "shopkart.orders.pending-timeout-minutes=15",
            "spring.datasource.url=jdbc:h2:mem:schedulertestdb;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE;MODE=PostgreSQL"
    })
    class ScheduledAutoExpirationTests {

        @Autowired
        private OrderService schedOrderService;

        @Autowired
        private CartService schedCartService;

        @Autowired
        private UserRepository schedUserRepository;

        @Autowired
        private AddressRepository schedAddressRepository;

        @Autowired
        private CategoryRepository schedCategoryRepository;

        @Autowired
        private ProductRepository schedProductRepository;

        @Autowired
        private OrderRepository schedOrderRepository;

        @Test
        @DisplayName("8. @Scheduled job automatically cancels expired PENDING orders and restores stock without manual invocation")
        void testScheduledJobFiresAutomatically() throws Exception {
            User u = schedUserRepository.findByEmail("buyer@shopkart.com").orElseThrow();
            User s = schedUserRepository.findByEmail("seller@shopkart.com").orElseThrow();
            Address addr = schedAddressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(u.getId()).get(0);
            Category cat = schedCategoryRepository.findAll().get(0);

            Product p = new Product();
            p.setTitle("Auto Sched Product " + System.currentTimeMillis());
            p.setDescription("Scheduled expiry auto-trigger test");
            p.setBrand("ShopKart");
            p.setPrice(new BigDecimal("650.00"));
            p.setOriginalPrice(new BigDecimal("650.00"));
            p.setStock(10);
            p.setCategory(cat);
            p.setSeller(s);
            p = schedProductRepository.saveAndFlush(p);

            schedCartService.clearCart(u.getId());
            schedCartService.addToCart(u.getId(), new AddToCartRequest(p.getId(), 4));
            OrderDto orderDto = schedOrderService.createOrder(u.getId(), new CreateOrderRequest(addr.getId(), "UPI"));

            Order dbOrder = schedOrderRepository.findById(orderDto.getId()).orElseThrow();
            dbOrder.setCreatedAt(LocalDateTime.now().minusMinutes(20));
            schedOrderRepository.saveAndFlush(dbOrder);

            assertEquals(6, schedProductRepository.findById(p.getId()).orElseThrow().getStock());

            OrderStatus status = OrderStatus.PLACED;
            long deadline = System.currentTimeMillis() + 5000;
            while (System.currentTimeMillis() < deadline) {
                status = schedOrderRepository.findById(orderDto.getId()).orElseThrow().getOrderStatus();
                if (status == OrderStatus.CANCELLED) {
                    break;
                }
                Thread.sleep(100);
            }

            assertEquals(OrderStatus.CANCELLED, status, "@Scheduled job must automatically cancel expired PENDING order");
            assertEquals(10, schedProductRepository.findById(p.getId()).orElseThrow().getStock(),
                    "@Scheduled job must automatically restore reserved stock");
        }
    }

    @Nested
    @NestedTestConfiguration(NestedTestConfiguration.EnclosingConfiguration.OVERRIDE)
    @SpringBootTest
    @AutoConfigureMockMvc
    @TestPropertySource(properties = {
            "spring.datasource.url=jdbc:h2:mem:noprofiletestdb;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE;MODE=PostgreSQL",
            "payment.mock-enabled=true",
            "jwt.secret=9a3f2c4e6b8a1d0f5e7c2b4a6d8f0e1c3b5a7d9e1f3a5c7b9d1e3f5a7b9c1d3e"
    })
    class NoDefaultProfileComplianceTests {

        @Autowired
        private Environment environment;

        @Autowired
        private ApplicationContext applicationContext;

        @Autowired
        private PaymentService noProfilePaymentService;

        @Autowired
        private MockMvc noProfileMockMvc;

        @Test
        @DisplayName("9. Without explicit profile, active profiles do NOT default to dev, mock mode is off, and dev consoles are denied")
        void testNoDefaultDevProfile() throws Exception {
            assertFalse(Arrays.asList(environment.getActiveProfiles()).contains("dev"),
                    "Active profiles must NOT default to dev");
            assertFalse(applicationContext.containsBean("dataInitializer"),
                    "DataInitializer must NOT load when profile is unset");
            assertFalse(noProfilePaymentService.isMockMode(),
                    "Payment mock mode MUST NOT activate without dev/test profile even if payment.mock-enabled=true");

            noProfileMockMvc.perform(get("/swagger-ui.html"))
                    .andExpect(result -> assertTrue(List.of(401, 403).contains(result.getResponse().getStatus())));
            noProfileMockMvc.perform(get("/actuator/health"))
                    .andExpect(result -> assertTrue(List.of(401, 403).contains(result.getResponse().getStatus())));
        }
    }
}
