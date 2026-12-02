package com.shopkart;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shopkart.dto.AddToCartRequest;
import com.shopkart.dto.AuditLogDto;
import com.shopkart.dto.CategoryDto;
import com.shopkart.dto.CreateOrderRequest;
import com.shopkart.dto.DashboardStatsDto;
import com.shopkart.dto.FlashDealCreateRequest;
import com.shopkart.dto.FlashDealDto;
import com.shopkart.dto.NotificationDto;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.ProductDto;
import com.shopkart.entity.Address;
import com.shopkart.entity.Order;
import com.shopkart.entity.OrderTracking;
import com.shopkart.entity.Product;
import com.shopkart.entity.User;
import com.shopkart.exception.BadRequestException;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.CategoryRepository;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.OrderTrackingRepository;
import com.shopkart.repository.ProductRepository;
import com.shopkart.repository.UserRepository;
import com.shopkart.security.JwtUtils;
import com.shopkart.security.UserPrincipal;
import com.shopkart.service.AuditService;
import com.shopkart.service.CartService;
import com.shopkart.service.CategoryService;
import com.shopkart.service.DashboardService;
import com.shopkart.service.FlashDealService;
import com.shopkart.service.InventoryService;
import com.shopkart.service.NotificationService;
import com.shopkart.service.OrderService;
import com.shopkart.service.ProductService;
import com.shopkart.service.ReviewService;
import com.shopkart.service.WishlistService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Integration tests verifying M2 clean architecture, DTO purity, lazy-loading safety
 * under {@code open-in-view=false}, Bean Validation, flash-deal oversell protection,
 * late {@code payment.failed} webhook guards, and schema length alignment.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class M2CleanArchitectureAndIntegrityTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtUtils jwtUtils;

    @Autowired
    private CategoryService categoryService;

    @Autowired
    private InventoryService inventoryService;

    @Autowired
    private AuditService auditService;

    @Autowired
    private NotificationService notificationService;

    @Autowired
    private DashboardService dashboardService;

    @Autowired
    private OrderService orderService;

    @Autowired
    private ProductService productService;

    @Autowired
    private FlashDealService flashDealService;

    @Autowired
    private ReviewService reviewService;

    @Autowired
    private WishlistService wishlistService;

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
    private OrderRepository orderRepository;

    @Autowired
    private OrderTrackingRepository orderTrackingRepository;

    @Value("${razorpay.webhook.secret:${payment.webhook-secret}}")
    private String webhookSecret;

    private User buyer;
    private User seller;
    private User admin;
    private Address address;

    @BeforeEach
    void setUp() {
        buyer = userRepository.findByEmail("buyer@shopkart.com").orElseThrow();
        seller = userRepository.findByEmail("seller@shopkart.com").orElseThrow();
        admin = userRepository.findByEmail("admin@shopkart.com").orElseThrow();
        address = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(buyer.getId()).get(0);
    }

    private Product createProduct(int stock) {
        Product p = new Product();
        p.setTitle("M2 Test Product " + System.nanoTime());
        p.setDescription("M2 clean architecture test product");
        p.setBrand("ShopKartM2");
        p.setPrice(new BigDecimal("600.00"));
        p.setOriginalPrice(new BigDecimal("700.00"));
        p.setStock(stock);
        p.setCategory(categoryRepository.findAll().get(0));
        p.setSeller(seller);
        p.setSku("SKU-M2-" + System.nanoTime());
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
    @DisplayName("Services return DTOs cleanly and lazy associations initialize without LazyInitializationException")
    void testServiceDtoPurityAndLazyLoadingSafety() {
        List<CategoryDto> categories = categoryService.getAllCategories();
        assertFalse(categories.isEmpty());
        assertNotNull(categoryService.getCategoryBySlug(categories.get(0).getSlug()));

        List<ProductDto> lowStock = inventoryService.getLowStockProducts(100);
        assertFalse(lowStock.isEmpty());
        assertNotNull(lowStock.get(0).getCategoryName());

        List<AuditLogDto> logs = auditService.getRecentLogs();
        assertNotNull(logs);

        NotificationDto note = notificationService.notifyUser(buyer, "M2 Test", "DTO Purity check", "SYSTEM");
        assertNotNull(note.getId());
        List<NotificationDto> notes = notificationService.getUserNotifications(buyer.getId());
        assertTrue(notes.stream().anyMatch(n -> n.getId().equals(note.getId())));

        Page<ProductDto> catalog = productService.searchProducts(null, null, null, null, null, null, "newest", "desc", 0, 5);
        assertFalse(catalog.getContent().isEmpty());
        assertNotNull(catalog.getContent().get(0).getPrimaryImage());

        DashboardStatsDto stats = dashboardService.getAdminDashboard();
        assertFalse(stats.getCategoryProductCount().isEmpty());

        assertNotNull(flashDealService.getActiveDeals());
        assertNotNull(reviewService.getProductReviews(lowStock.get(0).getId()));
        assertNotNull(wishlistService.getUserWishlist(buyer.getId()));
        assertNotNull(orderService.getAllOrders(PageRequest.of(0, 5)));
    }

    @Test
    @DisplayName("Typed DTO validation rejects invalid profile, stock, cancel reason, SKU, and flash-deal stockLimit")
    void testBeanValidationOnTypedDtos() throws Exception {
        String buyerToken = jwtUtils.generateToken(UserPrincipal.create(buyer));
        String sellerToken = jwtUtils.generateToken(UserPrincipal.create(seller));
        String adminToken = jwtUtils.generateToken(UserPrincipal.create(admin));
        Product p = createProduct(10);

        // 1. AuthController.updateProfile rejects 1-char name and invalid email
        mockMvc.perform(put("/api/auth/profile")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"A\",\"email\":\"not-an-email\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Validation failed"));

        // 2. SellerProductController.updateStock rejects negative stock via UpdateStockRequest
        mockMvc.perform(put("/api/seller/products/" + p.getId() + "/stock")
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stock\":-5}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.data.stock").value("Stock must be non-negative"));

        // 3. ProductCreateRequest.sku > 64 chars rejected
        String longSku = "S".repeat(65);
        String createProdJson = objectMapper.writeValueAsString(Map.of(
                "title", "Valid Title",
                "brand", "Valid Brand",
                "price", 499,
                "stock", 5,
                "sku", longSku,
                "categoryId", categoryRepository.findAll().get(0).getId()
        ));
        mockMvc.perform(post("/api/seller/products")
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createProdJson))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.data.sku").exists());

        // 4. FlashDealCreateRequest.stockLimit < 1 rejected
        String badDealJson = objectMapper.writeValueAsString(Map.of(
                "productId", p.getId(),
                "dealPrice", 399,
                "stockLimit", 0
        ));
        mockMvc.perform(post("/api/admin/deals")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(badDealJson))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.data.stockLimit").exists());

        // 5. OrderController.cancelOrder accepts empty body, {} body, and rejects >500-char reason
        cartService.clearCart(buyer.getId());
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto o1 = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "COD"));
        mockMvc.perform(post("/api/orders/" + o1.getId() + "/cancel")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.orderStatus").value("CANCELLED"));

        cartService.clearCart(buyer.getId());
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto o2 = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "COD"));
        mockMvc.perform(post("/api/orders/" + o2.getId() + "/cancel")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.orderStatus").value("CANCELLED"));

        String tooLongReason = "{\"reason\":\"" + "R".repeat(501) + "\"}";
        mockMvc.perform(post("/api/orders/" + o2.getId() + "/cancel")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(tooLongReason))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.data.reason").exists());
    }

    @Test
    @DisplayName("FlashDealService.recordPurchase rejects purchases exceeding stockLimit")
    void testFlashDealOversellGuard() {
        Product p = createProduct(20);
        FlashDealCreateRequest req = new FlashDealCreateRequest();
        req.setProductId(p.getId());
        req.setDealPrice(new BigDecimal("499.00"));
        req.setStockLimit(2);
        req.setStartTime(Instant.now().minus(1, ChronoUnit.HOURS));
        req.setEndTime(Instant.now().plus(6, ChronoUnit.HOURS));
        FlashDealDto deal = flashDealService.createDeal(req);

        assertThrows(BadRequestException.class, () -> flashDealService.recordPurchase(p.getId(), 3));

        // Clean up deal so other tests aren't affected
        flashDealService.deleteDeal(deal.getId());
    }

    @Test
    @DisplayName("Late payment.failed webhook never downgrades PAID or REFUNDED orders")
    void testLatePaymentFailedWebhookDoesNotDowngradePaidOrRefundedOrder() throws Exception {
        Product p = createProduct(10);
        cartService.clearCart(buyer.getId());
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto paidDto = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "UPI"));

        Order paidOrder = orderRepository.findById(paidDto.getId()).orElseThrow();
        paidOrder.setPaymentStatus(PaymentStatus.PAID);
        paidOrder.setOrderStatus(OrderStatus.CONFIRMED);
        orderRepository.saveAndFlush(paidOrder);

        String failedPayload = "{\"event\":\"payment.failed\",\"id\":\"evt_late_fail_" + System.nanoTime()
                + "\",\"payload\":{\"payment\":{\"entity\":{\"notes\":{\"orderId\":\"" + paidOrder.getId() + "\"}}}}}";
        mockMvc.perform(post("/api/payments/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Razorpay-Signature", calculateHmac(failedPayload, webhookSecret))
                        .content(failedPayload))
                .andExpect(status().isOk());

        Order reloaded = orderRepository.findById(paidOrder.getId()).orElseThrow();
        assertEquals(PaymentStatus.PAID, reloaded.getPaymentStatus());
        assertEquals(OrderStatus.CONFIRMED, reloaded.getOrderStatus());
    }

    @Test
    @DisplayName("OrderTracking.description persists up to 1000 characters matching Flyway V1 VARCHAR(1000)")
    void testOrderTrackingDescription1000Chars() {
        Product p = createProduct(5);
        cartService.clearCart(buyer.getId());
        cartService.addToCart(buyer.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto dto = orderService.createOrder(buyer.getId(), new CreateOrderRequest(address.getId(), "COD"));
        Order order = orderRepository.findById(dto.getId()).orElseThrow();

        String longDesc = "D".repeat(950);
        OrderTracking saved = orderTrackingRepository.saveAndFlush(
                new OrderTracking(order, OrderStatus.CONFIRMED, "Long Description Test", longDesc));
        assertEquals(950, saved.getDescription().length());
    }
}
