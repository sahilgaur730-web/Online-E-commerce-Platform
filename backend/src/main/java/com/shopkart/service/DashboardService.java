package com.shopkart.service;

import com.shopkart.dto.DashboardStatsDto;
import com.shopkart.dto.OrderDto;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.entity.Product;
import com.shopkart.model.Role;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.ProductRepository;
import com.shopkart.repository.UserRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Read-only aggregation service compiling platform-wide admin and vendor-scoped seller dashboard metrics.
 */
@Service
@Transactional(readOnly = true)
public class DashboardService {

    private final UserRepository userRepository;
    private final ProductRepository productRepository;
    private final OrderRepository orderRepository;
    private final OrderService orderService;
    private final OrderMapper orderMapper;

    public DashboardService(
            UserRepository userRepository,
            ProductRepository productRepository,
            OrderRepository orderRepository,
            OrderService orderService,
            OrderMapper orderMapper) {
        this.userRepository = userRepository;
        this.productRepository = productRepository;
        this.orderRepository = orderRepository;
        this.orderService = orderService;
        this.orderMapper = orderMapper;
    }

    /**
     * Aggregates platform totals, revenue, order status counts, recent orders, and per-category
     * product counts using a single grouped query instead of loading category product lists.
     *
     * @return populated {@link DashboardStatsDto}
     */
    public DashboardStatsDto getAdminDashboard() {
        DashboardStatsDto dto = new DashboardStatsDto();
        dto.setTotalUsers(userRepository.count());
        dto.setTotalSellers(userRepository.countByRole(Role.SELLER));
        dto.setTotalProducts(productRepository.count());
        dto.setTotalOrders(orderRepository.count());

        BigDecimal revenue = orderRepository.sumTotalRevenueByPaymentStatus(PaymentStatus.PAID);
        dto.setTotalRevenue(revenue != null ? revenue : BigDecimal.ZERO);

        dto.setPendingOrders(orderRepository.countByOrderStatus(OrderStatus.PLACED) + orderRepository.countByOrderStatus(OrderStatus.CONFIRMED));
        dto.setDeliveredOrders(orderRepository.countByOrderStatus(OrderStatus.DELIVERED));
        dto.setLowStockCount(productRepository.countByStockLessThan(10));

        List<OrderDto> recent = orderMapper.toDtoList(
                orderRepository.findAllByOrderByCreatedAtDesc(PageRequest.of(0, 10)).getContent());
        dto.setRecentOrders(recent);

        // Single grouped COUNT query eliminates loading full Product entity graphs per category
        Map<String, Long> categoryCount = new HashMap<>();
        for (Object[] row : productRepository.countProductsGroupedByCategoryName()) {
            String categoryName = (String) row[0];
            long count = ((Number) row[1]).longValue();
            categoryCount.put(categoryName, count);
        }
        dto.setCategoryProductCount(categoryCount);

        return dto;
    }

    public DashboardStatsDto getSellerDashboard(Long sellerId) {
        DashboardStatsDto dto = new DashboardStatsDto();
        List<Product> products = productRepository.findBySellerIdOrderByCreatedAtDesc(sellerId);
        dto.setTotalProducts(products.size());

        List<OrderDto> sellerOrders = orderService.getOrdersBySeller(sellerId);
        dto.setTotalOrders(sellerOrders.size());

        BigDecimal sellerRev = orderRepository.sumSellerRevenue(sellerId, PaymentStatus.PAID);
        dto.setTotalRevenue(sellerRev != null ? sellerRev : BigDecimal.ZERO);

        long lowStock = products.stream().filter(p -> p.getStock() < 10).count();
        dto.setLowStockCount(lowStock);

        long pending = sellerOrders.stream()
                .filter(o -> o.getOrderStatus() == OrderStatus.PLACED || o.getOrderStatus() == OrderStatus.CONFIRMED)
                .count();
        dto.setPendingOrders(pending);

        long delivered = sellerOrders.stream()
                .filter(o -> o.getOrderStatus() == OrderStatus.DELIVERED)
                .count();
        dto.setDeliveredOrders(delivered);

        dto.setRecentOrders(sellerOrders.stream().limit(10).collect(Collectors.toList()));

        return dto;
    }
}
