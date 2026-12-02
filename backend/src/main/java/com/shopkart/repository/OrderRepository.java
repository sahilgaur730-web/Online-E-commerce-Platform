package com.shopkart.repository;

import com.shopkart.entity.Order;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Repository
public interface OrderRepository extends JpaRepository<Order, Long> {

    @Override
    @EntityGraph(attributePaths = {"buyer", "items", "items.product", "items.product.seller"})
    Optional<Order> findById(Long id);

    @EntityGraph(attributePaths = {"buyer", "items", "items.product", "items.product.seller"})
    List<Order> findByBuyerIdOrderByCreatedAtDesc(Long buyerId);

    @EntityGraph(attributePaths = {"buyer", "items", "items.product", "items.product.seller"})
    Optional<Order> findByOrderNumber(String orderNumber);

    @EntityGraph(attributePaths = {"buyer", "items", "items.product", "items.product.seller"})
    Optional<Order> findByIdAndBuyerId(Long id, Long buyerId);

    // Pessimistic write lock without collection LEFT JOIN so PostgreSQL FOR UPDATE remains valid
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT o FROM Order o WHERE o.id = :id")
    Optional<Order> findByIdForUpdate(@Param("id") Long id);

    // Load @ManyToOne buyer only; items/subOrders/tracking are batch-fetched to keep DB-level pagination
    @EntityGraph(attributePaths = {"buyer"})
    Page<Order> findAllByOrderByCreatedAtDesc(Pageable pageable);

    @EntityGraph(attributePaths = {"buyer", "items", "items.product", "items.product.seller"})
    @Query("SELECT DISTINCT o FROM Order o JOIN o.items item WHERE item.product.seller.id = :sellerId ORDER BY o.createdAt DESC")
    List<Order> findOrdersBySellerId(@Param("sellerId") Long sellerId);

    @Query("SELECT o FROM Order o WHERE o.orderStatus = :orderStatus " +
           "AND o.paymentStatus IN :paymentStatuses " +
           "AND (o.paymentMethod IS NULL OR UPPER(o.paymentMethod) <> 'COD') " +
           "AND o.createdAt < :cutoff")
    List<Order> findExpiredUnpaidOrders(
            @Param("orderStatus") OrderStatus orderStatus,
            @Param("paymentStatuses") List<PaymentStatus> paymentStatuses,
            @Param("cutoff") LocalDateTime cutoff);

    @Query("SELECT o.id FROM Order o WHERE o.orderStatus = :orderStatus " +
           "AND o.paymentStatus IN :paymentStatuses " +
           "AND (o.paymentMethod IS NULL OR UPPER(o.paymentMethod) <> 'COD') " +
           "AND o.createdAt < :cutoff")
    List<Long> findExpiredUnpaidOrderIds(
            @Param("orderStatus") OrderStatus orderStatus,
            @Param("paymentStatuses") List<PaymentStatus> paymentStatuses,
            @Param("cutoff") LocalDateTime cutoff);

    long countByOrderStatus(OrderStatus orderStatus);

    @Query("SELECT COALESCE(SUM(o.finalAmount), 0) FROM Order o WHERE o.paymentStatus = :paymentStatus")
    BigDecimal sumTotalRevenueByPaymentStatus(@Param("paymentStatus") PaymentStatus paymentStatus);

    @Query("SELECT COALESCE(SUM(item.subtotal), 0) FROM Order o JOIN o.items item WHERE item.product.seller.id = :sellerId AND o.paymentStatus = :paymentStatus")
    BigDecimal sumSellerRevenue(@Param("sellerId") Long sellerId, @Param("paymentStatus") PaymentStatus paymentStatus);
}
