package com.shopkart;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shopkart.config.properties.JwtProperties;
import com.shopkart.config.properties.PaymentProperties;
import com.shopkart.config.properties.RateLimitProperties;
import com.shopkart.dto.AddToCartRequest;
import com.shopkart.dto.AddressDto;
import com.shopkart.dto.CreateOrderRequest;
import com.shopkart.dto.NotificationDto;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.PaymentIntentRequest;
import com.shopkart.dto.PaymentResponse;
import com.shopkart.entity.Address;
import com.shopkart.entity.CartItem;
import com.shopkart.entity.Category;
import com.shopkart.entity.PaymentTransaction;
import com.shopkart.entity.Product;
import com.shopkart.entity.User;
import com.shopkart.entity.WebhookEvent;
import com.shopkart.exception.BadRequestException;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.model.Role;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.CartItemRepository;
import com.shopkart.repository.CategoryRepository;
import com.shopkart.repository.NotificationRepository;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.PaymentTransactionRepository;
import com.shopkart.repository.ProductRepository;
import com.shopkart.repository.UserRepository;
import com.shopkart.repository.WebhookEventRepository;
import com.shopkart.security.JwtUtils;
import com.shopkart.security.RateLimitingFilter;
import com.shopkart.security.UserPrincipal;
import com.shopkart.service.AddressService;
import com.shopkart.service.CartService;
import com.shopkart.service.FileUploadService;
import com.shopkart.service.NotificationService;
import com.shopkart.service.OrderService;
import com.shopkart.service.PaymentService;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.NestedTestConfiguration;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;

import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Integration and unit verification suite for M1 security hardening controls:
 * secret entropy fail-fast, rate limiting, security headers, upload magic bytes,
 * webhook SHA-256 fallback and amount verification, and BOLA HTTP 403 alignment.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class M1SecurityHardeningTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private FileUploadService fileUploadService;

    @Autowired
    private PaymentService paymentService;

    @Autowired
    private OrderService orderService;

    @Autowired
    private CartService cartService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private AddressRepository addressRepository;

    @Autowired
    private CartItemRepository cartItemRepository;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private WebhookEventRepository webhookEventRepository;

    @Autowired
    private PaymentTransactionRepository paymentTransactionRepository;

    @Autowired
    private NotificationService notificationService;

    @Autowired
    private NotificationRepository notificationRepository;

    @Autowired
    private AddressService addressService;

    @Autowired
    private JwtUtils jwtUtils;

    @Value("${razorpay.webhook.secret:${payment.webhook-secret}}")
    private String webhookSecret;

    private User buyer1;
    private User buyer2;
    private User seller1;
    private User seller2;
    private Address buyer1Address;
    private Category category;

    @BeforeEach
    void setUp() {
        buyer1 = userRepository.findByEmail("buyer@shopkart.com").orElseThrow();
        buyer2 = userRepository.findByEmail("m1_other_buyer@shopkart.com")
                .orElseGet(() -> userRepository.save(
                        new User("Other Buyer", "m1_other_buyer@shopkart.com", "pass123", Role.BUYER, "9876500099")));
        seller1 = userRepository.findByEmail("seller@shopkart.com").orElseThrow();
        seller2 = userRepository.findByEmail("fashionhub@shopkart.com").orElseThrow();
        buyer1Address = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(buyer1.getId()).get(0);
        category = categoryRepository.findAll().get(0);
    }

    private Product createProduct(User owner, int stock) {
        Product p = new Product();
        p.setTitle("M1 Security Test Product " + System.nanoTime());
        p.setDescription("Security test item");
        p.setBrand("ShopKartSec");
        p.setPrice(new BigDecimal("500.00"));
        p.setOriginalPrice(new BigDecimal("600.00"));
        p.setStock(stock);
        p.setCategory(category);
        p.setSeller(owner);
        p.setSku("SKU-M1-" + System.nanoTime());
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
    @DisplayName("JwtProperties rejects placeholders, repeated chars, and low diversity; accepts strong secrets")
    void testJwtPropertiesFailFastValidation() {
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        // 1. Placeholder string (>= 32 chars) rejected
        JwtProperties placeholderProps = new JwtProperties();
        placeholderProps.setEnvironment(prodEnv);
        placeholderProps.setSecret("<your-256-bit-random-hex-or-base64-secret>");
        assertThrows(IllegalStateException.class, placeholderProps::validateEntropy);

        // 2. Repeated-character string rejected
        JwtProperties repeatedProps = new JwtProperties();
        repeatedProps.setEnvironment(prodEnv);
        repeatedProps.setSecret("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
        assertThrows(IllegalStateException.class, repeatedProps::validateEntropy);

        // 3. Low distinct character count (< 10 distinct chars) rejected
        JwtProperties lowDiversityProps = new JwtProperties();
        lowDiversityProps.setEnvironment(prodEnv);
        lowDiversityProps.setSecret("12345612345612345612345612345612");
        assertThrows(IllegalStateException.class, lowDiversityProps::validateEntropy);

        // 4. Test secret rejected in prod
        JwtProperties testSecretInProd = new JwtProperties();
        testSecretInProd.setEnvironment(prodEnv);
        testSecretInProd.setSecret("my-test-secret-with-many-distinct-chars-12345");
        assertThrows(IllegalStateException.class, testSecretInProd::validateEntropy);

        // 5. High-entropy secret accepted in prod
        JwtProperties validProps = new JwtProperties();
        validProps.setEnvironment(prodEnv);
        validProps.setSecret("9a3f2c4e6b8a1d0f5e7c2b4a6d8f0e1c3b5a7d9e1f3a5c7b9d1e3f5a7b9c1d3e");
        validProps.validateEntropy();
    }

    @Test
    @DisplayName("PaymentProperties fails fast in prod on mockEnabled=true or placeholder keys")
    void testPaymentPropertiesProdFailFast() {
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        PaymentProperties mockInProd = new PaymentProperties();
        mockInProd.setEnvironment(prodEnv);
        mockInProd.setMockEnabled(true);
        assertThrows(IllegalStateException.class, mockInProd::validateConfig);

        PaymentProperties placeholderKeys = new PaymentProperties();
        placeholderKeys.setEnvironment(prodEnv);
        placeholderKeys.setMockEnabled(false);
        placeholderKeys.setSandboxKey("<your-razorpay-key-id>");
        placeholderKeys.setSandboxSecret("live_secret_value_with_entropy_12345");
        placeholderKeys.setWebhookSecret("whsec_live_value_with_entropy_12345");
        assertThrows(IllegalStateException.class, placeholderKeys::validateConfig);

        PaymentProperties testPlaceholderKey = new PaymentProperties();
        testPlaceholderKey.setEnvironment(prodEnv);
        testPlaceholderKey.setMockEnabled(false);
        testPlaceholderKey.setSandboxKey("rzp_test_placeholder_999");
        testPlaceholderKey.setSandboxSecret("live_secret_value_with_entropy_12345");
        testPlaceholderKey.setWebhookSecret("whsec_live_value_with_entropy_12345");
        assertThrows(IllegalStateException.class, testPlaceholderKey::validateConfig);

        PaymentProperties validProd = new PaymentProperties();
        validProd.setEnvironment(prodEnv);
        validProd.setMockEnabled(false);
        validProd.setSandboxKey("rzp_live_validProdKey98765");
        validProd.setSandboxSecret("live_secret_value_with_entropy_12345");
        validProd.setWebhookSecret("whsec_live_value_with_entropy_12345");
        validProd.validateConfig();
    }

    @Test
    @DisplayName("Security headers (X-Content-Type-Options, X-Frame-Options, Referrer-Policy, CSP, HSTS) are emitted")
    void testSecurityHeadersPresent() throws Exception {
        mockMvc.perform(get("/api/products").secure(true))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("X-Frame-Options", "SAMEORIGIN"))
                .andExpect(header().string("Referrer-Policy", "strict-origin-when-cross-origin"))
                .andExpect(header().string("Content-Security-Policy",
                        org.hamcrest.Matchers.containsString("default-src 'self'")))
                .andExpect(header().string("Strict-Transport-Security",
                        org.hamcrest.Matchers.containsString("max-age=31536000")));
    }

    @Test
    @DisplayName("FileUploadService enforces magic bytes for all MIME types and rejects disguised binaries")
    void testFileUploadMagicByteEnforcementAcrossAllMimeTypes() {
        // Spoofed image/png with HTML payload -> rejected
        MockMultipartFile htmlAsPng = new MockMultipartFile(
                "file",
                "evil.png",
                "image/png",
                "<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8)
        );
        assertThrows(BadRequestException.class, () -> fileUploadService.uploadFile(htmlAsPng, "seller@shopkart.com"));

        // Spoofed image/webp with WAV RIFF header (no WEBP signature at bytes 8..11) -> rejected
        byte[] wavHeader = new byte[]{'R', 'I', 'F', 'F', 0x24, 0x00, 0x00, 0x00, 'W', 'A', 'V', 'E'};
        MockMultipartFile wavAsWebp = new MockMultipartFile("file", "audio.webp", "image/webp", wavHeader);
        assertThrows(BadRequestException.class, () -> fileUploadService.uploadFile(wavAsWebp, "seller@shopkart.com"));

        // Genuine WebP header -> accepted
        byte[] validWebp = new byte[]{'R', 'I', 'F', 'F', 0x24, 0x00, 0x00, 0x00, 'W', 'E', 'B', 'P'};
        MockMultipartFile okWebp = new MockMultipartFile("file", "photo.webp", "image/webp", validWebp);
        Map<String, Object> webpResult = fileUploadService.uploadFile(okWebp, "seller@shopkart.com");
        assertTrue(String.valueOf(webpResult.get("imageUrl")).endsWith(".webp"));

        // Genuine JPEG header -> accepted
        byte[] validJpeg = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0x00, 0x10};
        MockMultipartFile okJpeg = new MockMultipartFile("file", "photo.jpg", "image/jpeg", validJpeg);
        Map<String, Object> jpegResult = fileUploadService.uploadFile(okJpeg, "seller@shopkart.com");
        assertTrue(String.valueOf(jpegResult.get("imageUrl")).endsWith(".jpg"));
    }

    @Test
    @DisplayName("Webhook fallback uses SHA-256 hex digest and rejects tampered/mismatched capture amounts")
    void testWebhookSha256FallbackAndAmountVerification() throws Exception {
        Product p = createProduct(seller1, 10);
        cartService.clearCart(buyer1.getId());
        cartService.addToCart(buyer1.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto order = orderService.createOrder(buyer1.getId(), new CreateOrderRequest(buyer1Address.getId(), "UPI"));

        // 1. Tampered amount (100 paise instead of 50000 paise) -> rejected with 400 Bad Request, order stays PLACED/PENDING
        String tamperedPayload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{"
                + "\"id\":\"pay_tamper_amt\",\"amount\":100,\"notes\":{\"orderId\":\"" + order.getId() + "\"}}}}}";
        String tamperedSig = calculateHmac(tamperedPayload, webhookSecret);
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", tamperedSig)
                        .content(tamperedPayload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));

        var afterTamper = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(OrderStatus.PLACED, afterTamper.getOrderStatus());
        assertEquals(PaymentStatus.PENDING, afterTamper.getPaymentStatus());

        // 2. Valid matching amount without explicit "id" -> SHA-256 fallback eventId recorded ("WH_HASH_" + 64 hex chars)
        long expectedPaise = order.getFinalAmount().multiply(new BigDecimal(100)).longValue();
        String validNoIdPayload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{"
                + "\"id\":\"pay_sha256_" + System.nanoTime() + "\",\"amount\":" + expectedPaise
                + ",\"notes\":{\"orderId\":\"" + order.getId() + "\"}}}}}";
        String validSig = calculateHmac(validNoIdPayload, webhookSecret);
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", validSig)
                        .content(validNoIdPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        List<WebhookEvent> events = webhookEventRepository.findAll();
        boolean foundSha256Event = events.stream()
                .map(WebhookEvent::getEventId)
                .anyMatch(id -> id.startsWith("WH_HASH_") && id.length() == "WH_HASH_".length() + 64);
        assertTrue(foundSha256Event, "Fallback webhook eventId must use 64-char SHA-256 hex digest");
    }

    @Test
    @DisplayName("PaymentService sanitizes Razorpay SDK exceptions without leaking internal details")
    void testRazorpayExceptionMessageSanitized() {
        Product p = createProduct(seller1, 5);
        cartService.clearCart(buyer1.getId());
        cartService.addToCart(buyer1.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto order = orderService.createOrder(buyer1.getId(), new CreateOrderRequest(buyer1Address.getId(), "CARD"));

        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        PaymentService isolated = new PaymentService(
                orderRepository, null, null, null, null, null, null, prodEnv);
        ReflectionTestUtils.setField(isolated, "razorpayKeyId", "rzp_live_invalid");
        ReflectionTestUtils.setField(isolated, "razorpayKeySecret", "invalid_secret_for_sdk_error");
        ReflectionTestUtils.setField(isolated, "mockEnabled", false);

        BadRequestException ex = assertThrows(BadRequestException.class, () ->
                isolated.createPaymentIntent(buyer1.getId(), new com.shopkart.dto.PaymentIntentRequest(order.getId())));
        assertEquals("Payment gateway order creation failed. Please try again later.", ex.getMessage());
    }

    @Test
    @DisplayName("BOLA ownership checks across Order, Payment, Cart, and Product endpoints return 403 Forbidden")
    void testBolaOwnershipEndpointsReturn403Forbidden() throws Exception {
        Product seller1Product = createProduct(seller1, 10);
        cartService.clearCart(buyer1.getId());
        cartService.addToCart(buyer1.getId(), new AddToCartRequest(seller1Product.getId(), 1));
        OrderDto buyer1Order = orderService.createOrder(buyer1.getId(), new CreateOrderRequest(buyer1Address.getId(), "CARD"));

        // Add another item to buyer1's cart to test Cart BOLA
        CartItem buyer1CartItem = cartItemRepository.save(new CartItem(buyer1, seller1Product, 1));

        String buyer2Token = jwtUtils.generateToken(UserPrincipal.create(buyer2));
        String seller2Token = jwtUtils.generateToken(UserPrincipal.create(seller2));

        // Order GET, sub-orders GET, cancel POST by another buyer -> 403
        mockMvc.perform(get("/api/orders/" + buyer1Order.getId())
                        .header("Authorization", "Bearer " + buyer2Token))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/orders/" + buyer1Order.getId() + "/sub-orders")
                        .header("Authorization", "Bearer " + buyer2Token))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/orders/" + buyer1Order.getId() + "/cancel")
                        .header("Authorization", "Bearer " + buyer2Token))
                .andExpect(status().isForbidden());

        // Payment intent / verify by another buyer -> 403
        mockMvc.perform(post("/api/payments/create-intent")
                        .header("Authorization", "Bearer " + buyer2Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"orderId\":" + buyer1Order.getId() + "}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/payments/verify")
                        .header("Authorization", "Bearer " + buyer2Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"orderId\":" + buyer1Order.getId() + ",\"transactionId\":\"pay_x\",\"signature\":\"sig_x\"}"))
                .andExpect(status().isForbidden());

        // Cart update / remove by another buyer -> 403
        mockMvc.perform(put("/api/cart/items/" + buyer1CartItem.getId())
                        .header("Authorization", "Bearer " + buyer2Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"quantity\":2}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/cart/items/" + buyer1CartItem.getId())
                        .header("Authorization", "Bearer " + buyer2Token))
                .andExpect(status().isForbidden());

        // Product update / delete / stock update by another seller -> 403
        String updateBody = "{\"title\":\"Hijack\",\"description\":\"Desc\",\"brand\":\"B\",\"price\":100,"
                + "\"stock\":5,\"categoryId\":" + category.getId() + "}";
        mockMvc.perform(put("/api/seller/products/" + seller1Product.getId())
                        .header("Authorization", "Bearer " + seller2Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/seller/products/" + seller1Product.getId())
                        .header("Authorization", "Bearer " + seller2Token))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/api/seller/products/" + seller1Product.getId() + "/stock")
                        .header("Authorization", "Bearer " + seller2Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stock\":99}"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("C1: Webhook rejects missing amount, zero amount, and non-INR currency (USD) with 400 Bad Request")
    void testWebhookRejectsMissingAmountAndWrongCurrency() throws Exception {
        Product p = createProduct(seller1, 10);
        cartService.clearCart(buyer1.getId());
        cartService.addToCart(buyer1.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto order = orderService.createOrder(buyer1.getId(), new CreateOrderRequest(buyer1Address.getId(), "UPI"));

        // 1. Missing amount -> 400 Bad Request
        String missingAmountPayload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{"
                + "\"id\":\"pay_no_amt_" + System.nanoTime() + "\",\"currency\":\"INR\","
                + "\"notes\":{\"orderId\":\"" + order.getId() + "\"}}}}}";
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", calculateHmac(missingAmountPayload, webhookSecret))
                        .content(missingAmountPayload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));

        // 2. Zero amount -> 400 Bad Request
        String zeroAmountPayload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{"
                + "\"id\":\"pay_zero_amt_" + System.nanoTime() + "\",\"amount\":0,\"currency\":\"INR\","
                + "\"notes\":{\"orderId\":\"" + order.getId() + "\"}}}}}";
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", calculateHmac(zeroAmountPayload, webhookSecret))
                        .content(zeroAmountPayload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));

        // 3. Matching amount but wrong currency ("USD") -> 400 Bad Request
        long expectedPaise = order.getFinalAmount().multiply(new BigDecimal(100)).longValue();
        String usdPayload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{"
                + "\"id\":\"pay_usd_" + System.nanoTime() + "\",\"amount\":" + expectedPaise + ",\"currency\":\"USD\","
                + "\"notes\":{\"orderId\":\"" + order.getId() + "\"}}}}}";
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", calculateHmac(usdPayload, webhookSecret))
                        .content(usdPayload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));

        var untouched = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(OrderStatus.PLACED, untouched.getOrderStatus());
        assertEquals(PaymentStatus.PENDING, untouched.getPaymentStatus());
    }

    @Test
    @DisplayName("C2: Webhook supports order.paid payload.order.entity and blocks cross-order gateway order_id hijacking")
    void testWebhookOrderPaidOrderEntityAndGatewayOrderIdBinding() throws Exception {
        Product p = createProduct(seller1, 10);
        cartService.clearCart(buyer1.getId());
        cartService.addToCart(buyer1.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto orderA = orderService.createOrder(buyer1.getId(), new CreateOrderRequest(buyer1Address.getId(), "UPI"));
        PaymentResponse intentA = paymentService.createPaymentIntent(buyer1.getId(), new PaymentIntentRequest(orderA.getId()));

        cartService.clearCart(buyer1.getId());
        cartService.addToCart(buyer1.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto orderB = orderService.createOrder(buyer1.getId(), new CreateOrderRequest(buyer1Address.getId(), "UPI"));
        paymentService.createPaymentIntent(buyer1.getId(), new PaymentIntentRequest(orderB.getId()));

        long expectedPaiseB = orderB.getFinalAmount().multiply(new BigDecimal(100)).longValue();
        // Cross-order attack: order_id belongs to orderA, notes.orderId targets orderB -> 400 Bad Request
        String crossOrderPayload = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{"
                + "\"id\":\"pay_cross_" + System.nanoTime() + "\",\"order_id\":\"" + intentA.getGatewayOrderId() + "\","
                + "\"amount\":" + expectedPaiseB + ",\"currency\":\"INR\","
                + "\"notes\":{\"orderId\":\"" + orderB.getId() + "\"}}}}}";
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", calculateHmac(crossOrderPayload, webhookSecret))
                        .content(crossOrderPayload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));

        var orderBAfterAttack = orderRepository.findById(orderB.getId()).orElseThrow();
        assertEquals(OrderStatus.PLACED, orderBAfterAttack.getOrderStatus());
        assertEquals(PaymentStatus.PENDING, orderBAfterAttack.getPaymentStatus());

        // Legitimate order.paid using payload.order.entity (without payload.payment.entity) -> 200 OK
        long expectedPaiseA = orderA.getFinalAmount().multiply(new BigDecimal(100)).longValue();
        String orderPaidEntityOnly = "{\"event\":\"order.paid\",\"id\":\"evt_order_entity_" + System.nanoTime() + "\","
                + "\"payload\":{\"order\":{\"entity\":{\"id\":\"" + intentA.getGatewayOrderId() + "\","
                + "\"amount\":" + expectedPaiseA + ",\"currency\":\"inr\","
                + "\"notes\":{\"orderId\":\"" + orderA.getId() + "\"}}}}}";
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", calculateHmac(orderPaidEntityOnly, webhookSecret))
                        .content(orderPaidEntityOnly))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        var orderAAfterPaid = orderRepository.findById(orderA.getId()).orElseThrow();
        assertEquals(OrderStatus.CONFIRMED, orderAAfterPaid.getOrderStatus());
        assertEquals(PaymentStatus.PAID, orderAAfterPaid.getPaymentStatus());
        List<PaymentTransaction> txnsA = paymentTransactionRepository.findByOrderId(orderA.getId());
        assertTrue(txnsA.stream().anyMatch(pt -> pt.getStatus() == PaymentStatus.PAID));
    }

    @Test
    @DisplayName("C3: prod,dev profile combo rejects dev JWT secret, weak patterns, rzp_test_ keys, and short secrets")
    void testProdDevComboPropertiesFailFast() {
        MockEnvironment prodDevEnv = new MockEnvironment();
        prodDevEnv.setActiveProfiles("prod", "dev");

        // 1. Hardcoded dev secret must be rejected when prod is active alongside dev
        JwtProperties devSecretInProdDev = new JwtProperties();
        devSecretInProdDev.setEnvironment(prodDevEnv);
        devSecretInProdDev.setSecret("ShopKartDevSecretKey256BitSatisfyingEntropyRequirement123!");
        assertThrows(IllegalStateException.class, devSecretInProdDev::validateEntropy);

        // 2. Placeholder / low-entropy variants rejected
        JwtProperties yourSecretHere = new JwtProperties();
        yourSecretHere.setEnvironment(prodDevEnv);
        yourSecretHere.setSecret("YourSecretHere12345678901234567890");
        assertThrows(IllegalStateException.class, yourSecretHere::validateEntropy);

        JwtProperties changeMeUnderscore = new JwtProperties();
        changeMeUnderscore.setEnvironment(prodDevEnv);
        changeMeUnderscore.setSecret("change_me_1234567890123456789012");
        assertThrows(IllegalStateException.class, changeMeUnderscore::validateEntropy);

        JwtProperties lowDistinct = new JwtProperties();
        lowDistinct.setEnvironment(prodDevEnv);
        lowDistinct.setSecret("0123456789aaaaaaaaaaaaaaaaaaaaaa");
        assertThrows(IllegalStateException.class, lowDistinct::validateEntropy);

        // 3. PaymentProperties rejects mockEnabled, short secrets, and rzp_test_ keys in prod,dev
        PaymentProperties mockInProdDev = new PaymentProperties();
        mockInProdDev.setEnvironment(prodDevEnv);
        mockInProdDev.setMockEnabled(true);
        assertThrows(IllegalStateException.class, mockInProdDev::validateConfig);

        PaymentProperties shortPaymentSecret = new PaymentProperties();
        shortPaymentSecret.setEnvironment(prodDevEnv);
        shortPaymentSecret.setMockEnabled(false);
        shortPaymentSecret.setSandboxKey("rzp_live_validProdKey98765");
        shortPaymentSecret.setSandboxSecret("short_secret");
        shortPaymentSecret.setWebhookSecret("whsec_live_value_with_entropy_12345");
        assertThrows(IllegalStateException.class, shortPaymentSecret::validateConfig);

        PaymentProperties testKeyInProdDev = new PaymentProperties();
        testKeyInProdDev.setEnvironment(prodDevEnv);
        testKeyInProdDev.setMockEnabled(false);
        testKeyInProdDev.setSandboxKey("rzp_test_1234567890abcdef");
        testKeyInProdDev.setSandboxSecret("live_secret_value_with_entropy_12345");
        testKeyInProdDev.setWebhookSecret("whsec_live_value_with_entropy_12345");
        assertThrows(IllegalStateException.class, testKeyInProdDev::validateConfig);
    }

    @Test
    @DisplayName("C4: Concurrent identical webhook replays return 200 OK idempotently without HTTP 500")
    void testConcurrentDuplicateWebhookReplayReturnsIdempotentOk() throws Exception {
        Product p = createProduct(seller1, 10);
        cartService.clearCart(buyer1.getId());
        cartService.addToCart(buyer1.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto order = orderService.createOrder(buyer1.getId(), new CreateOrderRequest(buyer1Address.getId(), "UPI"));

        long expectedPaise = order.getFinalAmount().multiply(new BigDecimal(100)).longValue();
        String eventId = "evt_concurrent_replay_" + System.nanoTime();
        String payload = "{\"event\":\"payment.captured\",\"id\":\"" + eventId + "\","
                + "\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_conc_" + System.nanoTime() + "\","
                + "\"amount\":" + expectedPaise + ",\"currency\":\"INR\","
                + "\"notes\":{\"orderId\":\"" + order.getId() + "\"}}}}}";
        String signature = calculateHmac(payload, webhookSecret);

        int threads = 4;
        ExecutorService executor = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Integer>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            futures.add(executor.submit(() -> {
                ready.countDown();
                start.await();
                return mockMvc.perform(post("/api/payments/webhook")
                                .contentType(MediaType.APPLICATION_JSON)
                                .header("X-Razorpay-Signature", signature)
                                .content(payload))
                        .andReturn()
                        .getResponse()
                        .getStatus();
            }));
        }

        ready.await();
        start.countDown();

        List<Integer> statuses = new ArrayList<>();
        for (Future<Integer> future : futures) {
            statuses.add(future.get());
        }
        executor.shutdown();

        for (Integer status : statuses) {
            assertEquals(200, status, "Concurrent duplicate webhook replay must return 200 OK, got: " + statuses);
        }

        // Also race a webhook event without an Order lock to verify DataIntegrityViolationException recovery
        String noOrderEventId = "evt_no_order_race_" + System.nanoTime();
        String noOrderPayload = "{\"event\":\"refund.created\",\"id\":\"" + noOrderEventId + "\"}";
        String noOrderSig = calculateHmac(noOrderPayload, webhookSecret);

        ExecutorService executor2 = Executors.newFixedThreadPool(threads);
        CountDownLatch ready2 = new CountDownLatch(threads);
        CountDownLatch start2 = new CountDownLatch(1);
        List<Future<Integer>> futures2 = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            futures2.add(executor2.submit(() -> {
                ready2.countDown();
                start2.await();
                return mockMvc.perform(post("/api/payments/webhook")
                                .contentType(MediaType.APPLICATION_JSON)
                                .header("X-Razorpay-Signature", noOrderSig)
                                .content(noOrderPayload))
                        .andReturn()
                        .getResponse()
                        .getStatus();
            }));
        }
        ready2.await();
        start2.countDown();
        for (Future<Integer> future : futures2) {
            assertEquals(200, future.get(), "Unbound concurrent duplicate webhook replay must return 200 OK");
        }
        executor2.shutdown();

        long matchingEvents = webhookEventRepository.findAll().stream()
                .filter(e -> eventId.equals(e.getEventId()))
                .count();
        assertEquals(1, matchingEvents, "Exactly one WebhookEvent record must exist for eventId");
    }

    @Test
    @DisplayName("C5: Notification mark-as-read and Address update/delete BOLA checks return 403 Forbidden")
    void testNotificationAndAddressBolaReturn403Forbidden() throws Exception {
        NotificationDto notification = notificationService.notifyUser(
                buyer1, "Order Alert", "Test private notification", "ORDER");

        AddressDto dto = new AddressDto();
        dto.setFullName("Buyer One");
        dto.setPhone("9876543210");
        dto.setPincode("560001");
        dto.setStreetAddress("123 MG Road");
        dto.setCity("Bengaluru");
        dto.setState("Karnataka");
        dto.setAddressType("HOME");
        AddressDto createdAddress = addressService.addAddress(buyer1.getId(), dto);

        String buyer2Token = jwtUtils.generateToken(UserPrincipal.create(buyer2));
        String buyer1Token = jwtUtils.generateToken(UserPrincipal.create(buyer1));

        // 1. Cross-user PUT /api/notifications/{id}/read -> 403 Forbidden, stays unread
        mockMvc.perform(put("/api/notifications/" + notification.getId() + "/read")
                        .header("Authorization", "Bearer " + buyer2Token))
                .andExpect(status().isForbidden());
        assertFalse(notificationRepository.findById(notification.getId()).orElseThrow().isRead());

        // Owner can still mark as read -> 200 OK
        mockMvc.perform(put("/api/notifications/" + notification.getId() + "/read")
                        .header("Authorization", "Bearer " + buyer1Token))
                .andExpect(status().isOk());
        assertTrue(notificationRepository.findById(notification.getId()).orElseThrow().isRead());

        // 2. Cross-user PUT /api/addresses/{id} and DELETE /api/addresses/{id} -> 403 Forbidden
        String updateAddressJson = "{\"fullName\":\"Hijacked\",\"phone\":\"9999999999\",\"pincode\":\"110001\","
                + "\"streetAddress\":\"Fake Street\",\"city\":\"Delhi\",\"state\":\"Delhi\",\"addressType\":\"HOME\"}";
        mockMvc.perform(put("/api/addresses/" + createdAddress.getId())
                        .header("Authorization", "Bearer " + buyer2Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateAddressJson))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/addresses/" + createdAddress.getId())
                        .header("Authorization", "Bearer " + buyer2Token))
                .andExpect(status().isForbidden());

        Address persisted = addressRepository.findById(createdAddress.getId()).orElseThrow();
        assertEquals("Buyer One", persisted.getFullName());
    }

    @Test
    @DisplayName("C6: RateLimitingFilter strictly bounds tracked buckets to MAX_TRACKED_KEYS (10,000)")
    void testRateLimitingFilterEnforcesMaxTrackedKeysHardCap() throws Exception {
        RateLimitProperties props = new RateLimitProperties();
        props.setEnabled(true);
        props.setWindowSeconds(60);
        props.setAuthMaxRequests(5);
        props.setWebhookMaxRequests(10);

        RateLimitingFilter filter = new RateLimitingFilter(props, new ObjectMapper());
        for (int i = 0; i < 12_000; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setServletPath("/api/auth/login");
            req.setRemoteAddr("10." + ((i >> 16) & 0xFF) + "." + ((i >> 8) & 0xFF) + "." + (i & 0xFF));
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, new MockFilterChain());
        }

        Map<?, ?> buckets = (Map<?, ?>) ReflectionTestUtils.getField(filter, "requestBuckets");
        assertTrue(buckets != null && buckets.size() <= 10_000,
                "RateLimitingFilter bucket map size must never exceed 10,000, got: "
                        + (buckets != null ? buckets.size() : -1));
    }

    @Test
    @DisplayName("C7: FileUploadService requires 6-byte GIF87a/GIF89a header and enforces magic-to-extension match")
    void testFileUploadGif6AndExtensionMatchEnforcement() {
        // 1. 4-byte GIF8 rejected
        MockMultipartFile shortGif = new MockMultipartFile(
                "file", "tiny.gif", "image/gif", "GIF8".getBytes(StandardCharsets.US_ASCII));
        assertThrows(BadRequestException.class, () -> fileUploadService.uploadFile(shortGif, "seller@shopkart.com"));

        // 2. Full 6-byte GIF89a and GIF87a accepted with .gif extension
        byte[] gif89a = new byte[]{'G', 'I', 'F', '8', '9', 'a', 0x01, 0x00, 0x01, 0x00};
        MockMultipartFile validGif = new MockMultipartFile("file", "anim.gif", "image/gif", gif89a);
        Map<String, Object> gifResult = fileUploadService.uploadFile(validGif, "seller@shopkart.com");
        assertTrue(String.valueOf(gifResult.get("imageUrl")).endsWith(".gif"));

        // 3. Magic-to-extension mismatches rejected
        byte[] validJpeg = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0x00, 0x10};
        MockMultipartFile jpegAsPng = new MockMultipartFile("file", "photo.png", "image/png", validJpeg);
        assertThrows(BadRequestException.class, () -> fileUploadService.uploadFile(jpegAsPng, "seller@shopkart.com"));

        byte[] validPng = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D};
        MockMultipartFile pngAsJpg = new MockMultipartFile("file", "photo.jpg", "image/jpeg", validPng);
        assertThrows(BadRequestException.class, () -> fileUploadService.uploadFile(pngAsJpg, "seller@shopkart.com"));

        MockMultipartFile gifAsWebp = new MockMultipartFile("file", "photo.webp", "image/webp", gif89a);
        assertThrows(BadRequestException.class, () -> fileUploadService.uploadFile(gifAsWebp, "seller@shopkart.com"));
    }

    @Nested
    @NestedTestConfiguration(NestedTestConfiguration.EnclosingConfiguration.OVERRIDE)
    @SpringBootTest
    @AutoConfigureMockMvc
    @ActiveProfiles({"prod", "dev"})
    @TestPropertySource(properties = {
            "spring.datasource.url=jdbc:h2:mem:proddevlockdowndb;DB_CLOSE_DELAY=-1;MODE=PostgreSQL",
            "spring.datasource.driver-class-name=org.h2.Driver",
            "spring.datasource.username=sa",
            "spring.datasource.password=",
            "spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
            "spring.jpa.hibernate.ddl-auto=create-drop",
            "spring.flyway.enabled=false",
            "spring.cache.type=simple",
            "jwt.secret=c2hvcGthcnQtcHJvZC1kZXYtbG9ja2Rvd24tdGVzdC1qd3Qtc2VjcmV0LTI1NmJpdCE=",
            "jwt.expirationMs=86400000",
            "payment.mock-enabled=false",
            "payment.sandbox-key=rzp_live_prodDevLockdownKey987654",
            "payment.sandbox-secret=prod_dev_lockdown_secret_value_987654",
            "payment.webhook-secret=whsec_prod_dev_lockdown_987654321"
    })
    class ProdDevMultiProfileLockdownTests {

        @Autowired
        private MockMvc prodDevMockMvc;

        @Autowired
        private ApplicationContext applicationContext;

        @Autowired
        private UserRepository prodDevUserRepository;

        @Value("${jwt.secret}")
        private String prodDevSecret;

        @Test
        @DisplayName("C3: prod,dev enforces PROD_CSP, HSTS, DataInitializer exclusion, mockMode=false, and denyAll on dev endpoints")
        void testProdDevEnforcesProdSecurityPosture() throws Exception {
            assertFalse(applicationContext.containsBean("dataInitializer"),
                    "DataInitializer must NOT load when prod is active alongside dev");
            assertFalse(applicationContext.getBean(PaymentService.class).isMockMode(),
                    "Payment mock mode must remain disabled when prod is active alongside dev");

            prodDevMockMvc.perform(get("/api/products").secure(true))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Content-Security-Policy",
                            org.hamcrest.Matchers.containsString("script-src 'self';")))
                    .andExpect(header().string("Content-Security-Policy",
                            org.hamcrest.Matchers.not(
                                    org.hamcrest.Matchers.containsString("script-src 'self' 'unsafe-inline'"))))
                    .andExpect(header().string("Strict-Transport-Security",
                            org.hamcrest.Matchers.containsString("max-age=31536000")));

            User admin = prodDevUserRepository.findByEmail("admin_proddev@shopkart.com")
                    .orElseGet(() -> prodDevUserRepository.save(
                            new User("Admin", "admin_proddev@shopkart.com", "$2a$10$abcdefghij", Role.ADMIN, "9876543211")));
            SecretKey key = Keys.hmacShaKeyFor(prodDevSecret.getBytes(StandardCharsets.UTF_8));
            String adminToken = Jwts.builder()
                    .subject(admin.getEmail())
                    .claim("id", admin.getId())
                    .claim("name", admin.getName())
                    .claim("role", admin.getRole().name())
                    .issuedAt(new Date())
                    .expiration(new Date(System.currentTimeMillis() + 3600000))
                    .signWith(key)
                    .compact();

            for (String devPath : List.of("/actuator/health", "/swagger-ui.html", "/v3/api-docs", "/h2-console")) {
                prodDevMockMvc.perform(get(devPath))
                        .andExpect(status().isUnauthorized());
                prodDevMockMvc.perform(get(devPath)
                                .header("Authorization", "Bearer " + adminToken))
                        .andExpect(status().isForbidden());
            }
        }
    }

    @Nested
    @NestedTestConfiguration(NestedTestConfiguration.EnclosingConfiguration.OVERRIDE)
    @SpringBootTest
    @AutoConfigureMockMvc
    @ActiveProfiles("test")
    @TestPropertySource(properties = {
            "spring.datasource.url=jdbc:h2:mem:ratelimitdb;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE;MODE=PostgreSQL",
            "shopkart.rate-limit.enabled=true",
            "shopkart.rate-limit.window-seconds=60",
            "shopkart.rate-limit.auth-max-requests=3",
            "shopkart.rate-limit.webhook-max-requests=2"
    })
    class RateLimitingTests {

        @Autowired
        private MockMvc rateLimitMockMvc;

        @Autowired
        private RateLimitingFilter rateLimitingFilter;

        @BeforeEach
        void resetBuckets() {
            rateLimitingFilter.clearBuckets();
        }

        @Test
        @DisplayName("POST /api/auth/login returns 429 Too Many Requests when threshold exceeded")
        void testLoginRateLimit() throws Exception {
            String loginJson = "{\"email\":\"nobody@shopkart.com\",\"password\":\"wrongpass\"}";
            for (int i = 0; i < 3; i++) {
                rateLimitMockMvc.perform(post("/api/auth/login")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(loginJson))
                        .andExpect(status().isUnauthorized());
            }
            rateLimitMockMvc.perform(post("/api/auth/login")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(loginJson))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(header().exists("Retry-After"))
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.message").value("Too many requests. Please try again later."));
        }

        @Test
        @DisplayName("POST /api/auth/register returns 429 Too Many Requests when threshold exceeded")
        void testRegisterRateLimit() throws Exception {
            String invalidRegisterJson = "{}";
            for (int i = 0; i < 3; i++) {
                rateLimitMockMvc.perform(post("/api/auth/register")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(invalidRegisterJson))
                        .andExpect(status().isBadRequest());
            }
            rateLimitMockMvc.perform(post("/api/auth/register")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(invalidRegisterJson))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(jsonPath("$.success").value(false));
        }

        @Test
        @DisplayName("POST /api/payments/webhook returns 429 Too Many Requests when threshold exceeded")
        void testWebhookRateLimit() throws Exception {
            String payload = "{\"event\":\"payment.captured\"}";
            for (int i = 0; i < 2; i++) {
                rateLimitMockMvc.perform(post("/api/payments/webhook")
                                .contentType(MediaType.APPLICATION_JSON)
                                .header("X-Razorpay-Signature", "bad")
                                .content(payload))
                        .andExpect(status().isUnauthorized());
            }
            rateLimitMockMvc.perform(post("/api/payments/webhook")
                            .contentType(MediaType.APPLICATION_JSON)
                            .header("X-Razorpay-Signature", "bad")
                            .content(payload))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(jsonPath("$.success").value(false));
        }
    }
}
