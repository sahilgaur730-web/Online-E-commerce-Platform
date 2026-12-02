package com.shopkart;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shopkart.config.CacheConfig;
import com.shopkart.dto.AddToCartRequest;
import com.shopkart.dto.CreateOrderRequest;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.PaymentIntentRequest;
import com.shopkart.dto.PaymentResponse;
import com.shopkart.entity.Address;
import com.shopkart.entity.Category;
import com.shopkart.entity.Order;
import com.shopkart.entity.Product;
import com.shopkart.entity.User;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.model.Role;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.CategoryRepository;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.ProductRepository;
import com.shopkart.repository.UserRepository;
import com.shopkart.security.JwtUtils;
import com.shopkart.security.UserPrincipal;
import com.shopkart.service.CartService;
import com.shopkart.service.NotificationService;
import com.shopkart.service.OrderService;
import com.shopkart.service.PaymentService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cache.concurrent.ConcurrentMapCache;
import org.springframework.cache.interceptor.CacheErrorHandler;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Integration and contract test suite verifying HTTP contracts, Bean Validation,
 * RBAC enforcement (401/403), and resilient cache fallback across all REST controllers.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class ControllerContractAndRbacTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtUtils jwtUtils;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private AddressRepository addressRepository;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private CartService cartService;

    @Autowired
    private OrderService orderService;

    @Autowired
    private PaymentService paymentService;

    @Autowired
    private NotificationService notificationService;

    @Autowired
    private CacheConfig cacheConfig;

    @Value("${razorpay.webhook.secret:${payment.webhook-secret}}")
    private String webhookSecret;

    private User buyer;
    private User seller;
    private User admin;
    private Category category;
    private Address buyerAddress;

    private String buyerToken;
    private String sellerToken;
    private String adminToken;

    @BeforeEach
    void setUp() {
        buyer = userRepository.findByEmail("buyer@shopkart.com").orElseThrow();
        seller = userRepository.findByEmail("seller@shopkart.com").orElseThrow();
        admin = userRepository.findByEmail("admin@shopkart.com").orElseThrow();
        category = categoryRepository.findAll().get(0);
        buyerAddress = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(buyer.getId()).get(0);

        buyerToken = jwtUtils.generateToken(UserPrincipal.create(buyer));
        sellerToken = jwtUtils.generateToken(UserPrincipal.create(seller));
        adminToken = jwtUtils.generateToken(UserPrincipal.create(admin));
    }

    private Product createProduct(int stock) {
        Product p = new Product();
        p.setTitle("Contract Test Product " + System.nanoTime());
        p.setDescription("Controller contract test product");
        p.setBrand("ShopKartM3");
        p.setPrice(new BigDecimal("799.00"));
        p.setOriginalPrice(new BigDecimal("999.00"));
        p.setStock(stock);
        p.setCategory(category);
        p.setSeller(seller);
        p.setSku("SKU-M3-" + System.nanoTime());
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
    @DisplayName("AddressController: CRUD lifecycle, validation 400, unauthenticated 401, and 404")
    void testAddressControllerLifecycleAndValidation() throws Exception {
        mockMvc.perform(get("/api/addresses"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"\",\"phone\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Validation failed"));

        String createBody = objectMapper.writeValueAsString(Map.of(
                "fullName", "Contract Buyer",
                "phone", "9876543210",
                "pincode", "560001",
                "streetAddress", "42 Residency Road",
                "city", "Bengaluru",
                "state", "Karnataka",
                "addressType", "WORK",
                "default", false
        ));
        MvcResult createRes = mockMvc.perform(post("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.city").value("Bengaluru"))
                .andReturn();

        Long addressId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(get("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        String updateBody = objectMapper.writeValueAsString(Map.of(
                "fullName", "Contract Buyer Updated",
                "phone", "9876543211",
                "pincode", "560002",
                "streetAddress", "99 Church Street",
                "city", "Bengaluru",
                "state", "Karnataka",
                "addressType", "HOME",
                "default", false
        ));
        mockMvc.perform(put("/api/addresses/" + addressId)
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fullName").value("Contract Buyer Updated"));

        mockMvc.perform(delete("/api/addresses/" + addressId)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mockMvc.perform(delete("/api/addresses/9999999")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("AuthController: registration guards, login, wrong credentials 401, /me and /profile")
    void testAuthControllerContracts() throws Exception {
        mockMvc.perform(get("/api/auth/me"))
                .andExpect(status().isUnauthorized());

        String uniqueEmail = "m3_user_" + System.nanoTime() + "@shopkart.com";
        String registerPayload = objectMapper.writeValueAsString(Map.of(
                "name", "M3 Test Buyer",
                "email", uniqueEmail,
                "password", "StrongPass@123",
                "phone", "9988776655",
                "role", "BUYER"
        ));
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(registerPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.token").isNotEmpty())
                .andExpect(jsonPath("$.data.role").value("BUYER"));

        // Duplicate email rejected with 400
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(registerPayload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));

        // Direct ADMIN self-registration rejected with 400
        String adminRegisterPayload = objectMapper.writeValueAsString(Map.of(
                "name", "Rogue Admin",
                "email", "rogue_" + System.nanoTime() + "@shopkart.com",
                "password", "StrongPass@123",
                "phone", "9988776655",
                "role", "ADMIN"
        ));
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(adminRegisterPayload))
                .andExpect(status().isBadRequest());

        // Valid login
        MvcResult loginRes = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", uniqueEmail,
                                "password", "StrongPass@123"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.token").isNotEmpty())
                .andReturn();

        String newToken = objectMapper.readTree(loginRes.getResponse().getContentAsString())
                .path("data").path("token").asText();

        // Wrong password -> 401
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", uniqueEmail,
                                "password", "WrongPassword!"))))
                .andExpect(status().isUnauthorized());

        // /me and /profile
        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + newToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value(uniqueEmail));

        mockMvc.perform(put("/api/auth/profile")
                        .header("Authorization", "Bearer " + newToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "name", "M3 Updated Buyer",
                                "phone", "9111222333"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("M3 Updated Buyer"));
    }

    @Test
    @DisplayName("CartController: add, update, remove, clear, and invalid quantity/stock rejection")
    void testCartControllerCrudAndBoundaries() throws Exception {
        mockMvc.perform(get("/api/cart")).andExpect(status().isUnauthorized());

        Product p = createProduct(3);
        mockMvc.perform(delete("/api/cart/clear")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk());

        // Invalid quantity 0 -> 400
        mockMvc.perform(post("/api/cart/items")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":" + p.getId() + ",\"quantity\":0}"))
                .andExpect(status().isBadRequest());

        // Exceeds available stock -> 400
        mockMvc.perform(post("/api/cart/items")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":" + p.getId() + ",\"quantity\":10}"))
                .andExpect(status().isBadRequest());

        // Add valid item -> 200
        MvcResult addRes = mockMvc.perform(post("/api/cart/items")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":" + p.getId() + ",\"quantity\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andReturn();

        Long cartItemId = objectMapper.readTree(addRes.getResponse().getContentAsString())
                .path("data").path("items").get(0).path("id").asLong();

        mockMvc.perform(put("/api/cart/items/" + cartItemId)
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"quantity\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(2));

        mockMvc.perform(get("/api/cart")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(2));

        mockMvc.perform(delete("/api/cart/items/" + cartItemId)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(0));
    }

    @Test
    @DisplayName("CategoryController & DealController: public endpoints, admin CRUD, and RBAC 403")
    void testCategoryAndDealControllers() throws Exception {
        mockMvc.perform(get("/api/categories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(get("/api/categories/top"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(get("/api/categories/" + category.getSlug()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.slug").value(category.getSlug()));

        mockMvc.perform(get("/api/categories/non-existent-slug-" + System.nanoTime()))
                .andExpect(status().isNotFound());

        mockMvc.perform(get("/api/deals/active"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        // RBAC: BUYER and SELLER cannot access /api/admin/deals
        mockMvc.perform(get("/api/admin/deals")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/deals")
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isForbidden());

        Product dealProduct = createProduct(15);
        String dealBody = objectMapper.writeValueAsString(Map.of(
                "productId", dealProduct.getId(),
                "dealPrice", 599,
                "originalPrice", 999,
                "stockLimit", 5,
                "startTime", Instant.now().minus(10, ChronoUnit.MINUTES).toString(),
                "endTime", Instant.now().plus(2, ChronoUnit.HOURS).toString()
        ));
        MvcResult dealCreateRes = mockMvc.perform(post("/api/admin/deals")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(dealBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.productId").value(dealProduct.getId()))
                .andReturn();

        Long dealId = objectMapper.readTree(dealCreateRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(get("/api/admin/deals")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(put("/api/admin/deals/" + dealId + "/toggle")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.active").value(false));

        mockMvc.perform(delete("/api/admin/deals/" + dealId)
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));
    }

    @Test
    @DisplayName("NotificationController & WishlistController: list, unread count, read-all, and toggle")
    void testNotificationAndWishlistControllers() throws Exception {
        mockMvc.perform(get("/api/notifications")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/wishlist")).andExpect(status().isUnauthorized());

        notificationService.notifyUser(buyer, "M3 Alert", "Contract check message", "SYSTEM");

        mockMvc.perform(get("/api/notifications")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(get("/api/notifications/unread-count")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount").isNumber());

        mockMvc.perform(put("/api/notifications/read-all")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        Product p = createProduct(5);
        mockMvc.perform(post("/api/wishlist/" + p.getId())
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.inWishlist").value(true));

        mockMvc.perform(get("/api/wishlist/check/" + p.getId())
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.inWishlist").value(true));

        mockMvc.perform(get("/api/wishlist")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(post("/api/wishlist/" + p.getId())
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.inWishlist").value(false));

        mockMvc.perform(post("/api/wishlist/9999999")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("SellerProductController, SellerUploadController, SellerDashboardController & ReviewController")
    void testSellerAndReviewControllers() throws Exception {
        // BUYER blocked from seller endpoints -> 403
        mockMvc.perform(get("/api/seller/products")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/seller/dashboard")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/seller/dashboard")
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        // Create, list, update, update stock, and delete product as seller
        String createProdJson = objectMapper.writeValueAsString(Map.of(
                "title", "Seller Contract Product " + System.nanoTime(),
                "description", "Created via MockMvc contract test",
                "brand", "ShopKartSeller",
                "price", 1299,
                "originalPrice", 1599,
                "stock", 12,
                "sku", "SKU-SELL-" + System.nanoTime(),
                "categoryId", category.getId(),
                "imageUrls", List.of("https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600")
        ));
        MvcResult createProdRes = mockMvc.perform(post("/api/seller/products")
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createProdJson))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stock").value(12))
                .andReturn();

        Long productId = objectMapper.readTree(createProdRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(get("/api/seller/products")
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        String updateProdJson = objectMapper.writeValueAsString(Map.of(
                "title", "Seller Contract Product Updated",
                "description", "Updated description",
                "brand", "ShopKartSeller",
                "price", 1199,
                "stock", 15,
                "categoryId", category.getId()
        ));
        mockMvc.perform(put("/api/seller/products/" + productId)
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateProdJson))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Seller Contract Product Updated"));

        mockMvc.perform(put("/api/seller/products/" + productId + "/stock")
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stock\":25}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stock").value(25));

        // ReviewController: public GET + buyer POST + duplicate rejected 400 + self-review rejected 400
        mockMvc.perform(get("/api/products/" + productId + "/reviews"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(post("/api/products/" + productId + "/reviews")
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rating\":5,\"title\":\"Self\",\"comment\":\"Cannot self review\"}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/products/" + productId + "/reviews")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rating\":5,\"title\":\"Great\",\"comment\":\"Works reliably!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.rating").value(5));

        // Duplicate review by same buyer -> 400
        mockMvc.perform(post("/api/products/" + productId + "/reviews")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rating\":4,\"title\":\"Again\",\"comment\":\"Duplicate\"}"))
                .andExpect(status().isBadRequest());

        // SellerUploadController: valid PNG upload -> 200, non-image -> 400, buyer -> 403
        byte[] validPng = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D};
        MockMultipartFile pngFile = new MockMultipartFile("file", "product.png", "image/png", validPng);
        mockMvc.perform(multipart("/api/seller/upload")
                        .file(pngFile)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(multipart("/api/seller/upload")
                        .file(pngFile)
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.imageUrl").isNotEmpty());

        MockMultipartFile badFile = new MockMultipartFile("file", "script.png", "image/png",
                "<script>alert(1)</script>".getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart("/api/seller/upload")
                        .file(badFile)
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isBadRequest());

        mockMvc.perform(delete("/api/seller/products/" + productId)
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("AdminController: dashboard, users, role/active toggles, inventory, catalog flags, JDBC report & RBAC")
    void testAdminControllerEndpointsAndRbac() throws Exception {
        // BUYER and SELLER denied with 403
        mockMvc.perform(get("/api/admin/dashboard")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/admin/dashboard")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isMap());

        mockMvc.perform(get("/api/admin/reports/jdbc-sales-summary?topLimit=5")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(get("/api/admin/audit-logs")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(get("/api/admin/inventory/low-stock?threshold=50")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(get("/api/admin/catalog")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.content").isArray());

        // Temporary user for role & active moderation checks
        User tempUser = userRepository.save(new User(
                "Temp Mod User",
                "m3_mod_" + System.nanoTime() + "@shopkart.com",
                "$2a$10$dummyHashedPasswordValueForModTest1234567890",
                Role.BUYER,
                "9000011111"
        ));

        mockMvc.perform(put("/api/admin/users/" + tempUser.getId() + "/role")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"SELLER\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("SELLER"));

        mockMvc.perform(put("/api/admin/users/" + tempUser.getId() + "/toggle-active")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.active").value(false));

        // Product inventory & flags & delete
        Product p = createProduct(4);
        mockMvc.perform(put("/api/admin/inventory/" + p.getId() + "/stock")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stock\":19}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stock").value(19));

        mockMvc.perform(put("/api/admin/catalog/" + p.getId() + "/flags")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"featured\":true,\"dealOfTheDay\":false,\"topOffer\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.featured").value(true))
                .andExpect(jsonPath("$.data.topOffer").value(true));

        mockMvc.perform(delete("/api/admin/catalog/" + p.getId())
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));
    }

    @Test
    @DisplayName("CacheConfig CacheErrorHandler swallows Redis failures gracefully for DB fallback")
    void testCacheErrorHandlerResilience() {
        CacheErrorHandler handler = cacheConfig.errorHandler();
        assertNotNull(handler);
        ConcurrentMapCache cache = new ConcurrentMapCache("products");
        RuntimeException redisDown = new RuntimeException("Simulated Redis connection timeout");

        assertDoesNotThrow(() -> handler.handleCacheGetError(redisDown, cache, "key1"));
        assertDoesNotThrow(() -> handler.handleCachePutError(redisDown, cache, "key1", "val1"));
        assertDoesNotThrow(() -> handler.handleCacheEvictError(redisDown, cache, "key1"));
        assertDoesNotThrow(() -> handler.handleCacheClearError(redisDown, cache));
    }

    @Test
    @DisplayName("PaymentService payment.failed webhook resolves order by gateway order_id when notes.orderId is absent")
    void testPaymentFailedWebhookGatewayOrderIdFallback() throws Exception {
        Product p = createProduct(5);
        cartService.clearCart(buyer.getId());
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 2));
        OrderDto order = orderService.createOrder(buyer.getId(), new CreateOrderRequest(buyerAddress.getId(), "UPI"));
        PaymentResponse intent = paymentService.createPaymentIntent(buyer.getId(), new PaymentIntentRequest(order.getId()));

        String failedWithoutNotes = "{\"event\":\"payment.failed\",\"id\":\"evt_fail_gw_" + System.nanoTime() + "\","
                + "\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_fail_123\",\"order_id\":\""
                + intent.getGatewayOrderId() + "\"}}}}";

        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", calculateHmac(failedWithoutNotes, webhookSecret))
                        .content(failedWithoutNotes))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        Order updatedOrder = orderRepository.findById(order.getId()).orElseThrow();
        assertEquals(OrderStatus.CANCELLED, updatedOrder.getOrderStatus());
        assertEquals(PaymentStatus.FAILED, updatedOrder.getPaymentStatus());

        Product restoredProduct = productRepository.findById(p.getId()).orElseThrow();
        assertEquals(5, restoredProduct.getStock(), "Stock must be restored when payment.failed resolves via gateway order_id");
    }

    @Test
    @DisplayName("GlobalExceptionHandler returns 404 for unknown routes and 405 for unsupported methods instead of 500")
    void testGlobalExceptionHandlerNotFoundAndMethodNotAllowed() throws Exception {
        mockMvc.perform(get("/api/non-existent-endpoint-check")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.message").value("Resource not found"));

        mockMvc.perform(delete("/api/products")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.success").value(false));
    }
}
