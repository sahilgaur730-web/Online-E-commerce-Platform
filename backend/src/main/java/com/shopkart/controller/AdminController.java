package com.shopkart.controller;

import com.shopkart.common.ApiResponse;
import com.shopkart.dto.AuditLogDto;
import com.shopkart.dto.DashboardStatsDto;
import com.shopkart.dto.ProductDto;
import com.shopkart.dto.SalesReportDTO;
import com.shopkart.dto.UpdateProductFlagsRequest;
import com.shopkart.dto.UpdateRoleRequest;
import com.shopkart.dto.UpdateStockRequest;
import com.shopkart.dto.UserProfileDto;
import com.shopkart.model.Role;
import com.shopkart.security.UserPrincipal;
import com.shopkart.service.AnalyticsService;
import com.shopkart.service.AuditService;
import com.shopkart.service.DashboardService;
import com.shopkart.service.InventoryService;
import com.shopkart.service.ProductService;
import com.shopkart.service.UserService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.util.List;

/**
 * REST controller providing administrative management endpoints.
 * <p>
 * Accessible strictly to users with the {@code ROLE_ADMIN} authority.
 * Manages platform-wide analytics, user role elevations, account activation/deactivation,
 * audit log access, low-stock inventory overrides, and catalog curation flags.
 * </p>
 */
@RestController
@RequestMapping("/api/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminController {

    private final DashboardService dashboardService;
    private final UserService userService;
    private final AuditService auditService;
    private final InventoryService inventoryService;
    private final ProductService productService;
    private final AnalyticsService analyticsService;

    public AdminController(
            DashboardService dashboardService,
            UserService userService,
            AuditService auditService,
            InventoryService inventoryService,
            ProductService productService,
            AnalyticsService analyticsService) {
        this.dashboardService = dashboardService;
        this.userService = userService;
        this.auditService = auditService;
        this.inventoryService = inventoryService;
        this.productService = productService;
        this.analyticsService = analyticsService;
    }

    /**
     * Overloaded convenience method generating JDBC sales analytics summary with default top limit.
     *
     * @return response entity containing sales summary report
     */
    public ResponseEntity<ApiResponse<SalesReportDTO>> getJdbcSalesSummary() {
        return getJdbcSalesSummary(5);
    }

    /**
     * Generates a high-performance JDBC aggregate sales report for platform administrators.
     *
     * @param topLimit maximum number of top-selling products to include (default 5)
     * @return response entity containing {@link SalesReportDTO} with sales metrics and breakdowns
     */
    @GetMapping("/reports/jdbc-sales-summary")
    public ResponseEntity<ApiResponse<SalesReportDTO>> getJdbcSalesSummary(
            @RequestParam(required = false, defaultValue = "5") int topLimit) {
        SalesReportDTO report = analyticsService.generateSalesReport(topLimit);
        return ResponseEntity.ok(ApiResponse.success(report, "JDBC Sales analytics generated successfully"));
    }

    /**
     * Retrieves aggregated high-level statistics for the admin dashboard (revenue, active users, orders).
     *
     * @return response entity containing {@link DashboardStatsDto}
     */
    @GetMapping("/dashboard")
    public ResponseEntity<ApiResponse<DashboardStatsDto>> getDashboard() {
        return ResponseEntity.ok(ApiResponse.ok(dashboardService.getAdminDashboard()));
    }

    /**
     * Retrieves all registered user profiles on the platform.
     *
     * @return response entity containing a list of {@link UserProfileDto}
     */
    @GetMapping("/users")
    public ResponseEntity<ApiResponse<List<UserProfileDto>>> getAllUsers() {
        return ResponseEntity.ok(ApiResponse.ok(userService.getAllUsers()));
    }

    /**
     * Updates the role of a specified user (e.g. promoting to ADMIN or SELLER).
     *
     * @param id target user ID
     * @param request typed request containing target role
     * @param principal authenticated administrator performing the update
     * @return response entity containing updated {@link UserProfileDto}
     */
    @PutMapping("/users/{id}/role")
    public ResponseEntity<ApiResponse<UserProfileDto>> updateUserRole(
            @PathVariable Long id,
            @Valid @RequestBody UpdateRoleRequest request,
            @AuthenticationPrincipal UserPrincipal principal) {
        Role role = Role.valueOf(request.getRole().toUpperCase());
        UserProfileDto updated = userService.updateUserRole(id, role, principal.getEmail());
        return ResponseEntity.ok(ApiResponse.ok("User role updated", updated));
    }

    /**
     * Toggles the active status of a user account for moderation and suspension.
     *
     * @param id target user ID
     * @param principal authenticated administrator performing the status toggle
     * @return response entity containing updated {@link UserProfileDto}
     */
    @PutMapping("/users/{id}/toggle-active")
    public ResponseEntity<ApiResponse<UserProfileDto>> toggleUserActive(
            @PathVariable Long id,
            @AuthenticationPrincipal UserPrincipal principal) {
        UserProfileDto updated = userService.toggleUserActive(id, principal.getEmail());
        return ResponseEntity.ok(ApiResponse.ok("User active status updated", updated));
    }

    /**
     * Fetches recent security and business audit logs recorded across the platform.
     *
     * @return response entity containing list of {@link AuditLogDto} entries
     */
    @GetMapping("/audit-logs")
    public ResponseEntity<ApiResponse<List<AuditLogDto>>> getAuditLogs() {
        return ResponseEntity.ok(ApiResponse.ok(auditService.getRecentLogs()));
    }

    /**
     * Retrieves products whose inventory stock is at or below the specified threshold.
     *
     * @param threshold stock threshold integer (defaults to 10)
     * @return response entity containing list of low-stock {@link ProductDto} objects
     */
    @GetMapping("/inventory/low-stock")
    public ResponseEntity<ApiResponse<List<ProductDto>>> getLowStockProducts(@RequestParam(defaultValue = "10") int threshold) {
        return ResponseEntity.ok(ApiResponse.ok(inventoryService.getLowStockProducts(threshold)));
    }

    /**
     * Manually updates the stock quantity of a specific product with an audit record.
     *
     * @param productId product primary key ID
     * @param request typed request containing updated stock quantity
     * @param principal authenticated administrator updating inventory
     * @return response entity containing updated {@link ProductDto} object
     */
    @PutMapping("/inventory/{productId}/stock")
    public ResponseEntity<ApiResponse<ProductDto>> updateStock(
            @PathVariable Long productId,
            @Valid @RequestBody UpdateStockRequest request,
            @AuthenticationPrincipal UserPrincipal principal) {
        ProductDto updated = inventoryService.updateStockManually(productId, request.getStock(), principal.getEmail());
        return ResponseEntity.ok(ApiResponse.ok("Stock updated successfully", updated));
    }

    /**
     * Searches and browses the platform catalog with administrative filtering capabilities.
     *
     * @param keyword search keyword
     * @param categoryId category ID filter
     * @param brand brand name filter
     * @param minPrice minimum price filter
     * @param maxPrice maximum price filter
     * @param minRating minimum rating filter
     * @param sortBy sort field (defaults to "popularity")
     * @param sortDir sort direction (defaults to "desc")
     * @param page page index (0-based)
     * @param size page size
     * @return paged response entity of {@link ProductDto}
     */
    @GetMapping("/catalog")
    public ResponseEntity<ApiResponse<Page<ProductDto>>> getCatalog(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) Long categoryId,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) BigDecimal minPrice,
            @RequestParam(required = false) BigDecimal maxPrice,
            @RequestParam(required = false) Double minRating,
            @RequestParam(required = false, defaultValue = "popularity") String sortBy,
            @RequestParam(required = false, defaultValue = "desc") String sortDir,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ResponseEntity.ok(ApiResponse.ok(productService.searchProducts(
                keyword, categoryId, brand, minPrice, maxPrice, minRating, sortBy, sortDir, page, size)));
    }

    /**
     * Updates curation flags for a product such as featured, deal of the day, and top offer.
     *
     * @param productId product primary key ID
     * @param request typed request containing boolean curation flags
     * @param principal authenticated administrator updating flags
     * @return response entity containing updated {@link ProductDto}
     */
    @PutMapping("/catalog/{productId}/flags")
    public ResponseEntity<ApiResponse<ProductDto>> updateProductFlags(
            @PathVariable Long productId,
            @Valid @RequestBody(required = false) UpdateProductFlagsRequest request,
            @AuthenticationPrincipal UserPrincipal principal) {
        Boolean featured = request != null ? request.getFeatured() : null;
        Boolean dealOfTheDay = request != null ? request.getDealOfTheDay() : null;
        Boolean topOffer = request != null ? request.getTopOffer() : null;
        ProductDto updated = productService.updateProductFlags(
                productId, featured, dealOfTheDay, topOffer, principal.getEmail());
        return ResponseEntity.ok(ApiResponse.ok("Product flags updated successfully", updated));
    }

    /**
     * Administratively deletes a product from the platform catalog.
     *
     * @param productId target product ID
     * @param principal authenticated administrator performing deletion
     * @return response entity confirming removal
     */
    @DeleteMapping("/catalog/{productId}")
    public ResponseEntity<ApiResponse<Void>> deleteCatalogProduct(
            @PathVariable Long productId,
            @AuthenticationPrincipal UserPrincipal principal) {
        productService.deleteProduct(productId, principal.getId(), true);
        return ResponseEntity.ok(ApiResponse.ok("Product removed from catalog", null));
    }
}
