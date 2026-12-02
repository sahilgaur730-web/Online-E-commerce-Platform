package com.shopkart.repository;

import com.shopkart.entity.PaymentTransaction;
import com.shopkart.model.PaymentStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * Spring Data JPA Repository for {@link PaymentTransaction}.
 */
@Repository
public interface PaymentTransactionRepository extends JpaRepository<PaymentTransaction, Long> {

    Optional<PaymentTransaction> findTopByOrderIdAndStatusOrderByCreatedAtDesc(Long orderId, PaymentStatus status);

    Optional<PaymentTransaction> findTopByOrderIdAndStatusOrderByCreatedAtDescIdDesc(Long orderId, PaymentStatus status);

    Optional<PaymentTransaction> findTopByOrderIdAndGatewayOrderIdAndStatusOrderByCreatedAtDesc(
            Long orderId, String gatewayOrderId, PaymentStatus status);

    Optional<PaymentTransaction> findTopByOrderIdAndGatewayOrderIdAndStatusOrderByCreatedAtDescIdDesc(
            Long orderId, String gatewayOrderId, PaymentStatus status);

    List<PaymentTransaction> findByOrderId(Long orderId);

    List<PaymentTransaction> findByOrderIdAndStatus(Long orderId, PaymentStatus status);

    Optional<PaymentTransaction> findTopByGatewayOrderIdOrderByCreatedAtDescIdDesc(String gatewayOrderId);

    boolean existsByGatewayOrderIdAndOrderIdNot(String gatewayOrderId, Long orderId);
}
