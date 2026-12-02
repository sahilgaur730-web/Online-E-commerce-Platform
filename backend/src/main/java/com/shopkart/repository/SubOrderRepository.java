package com.shopkart.repository;

import com.shopkart.entity.SubOrder;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SubOrderRepository extends JpaRepository<SubOrder, Long> {

    @Override
    @EntityGraph(attributePaths = {"order", "order.buyer", "seller", "items", "items.product", "items.product.seller"})
    Optional<SubOrder> findById(Long id);

    @EntityGraph(attributePaths = {"order", "seller", "items", "items.product", "items.product.seller"})
    List<SubOrder> findByOrderIdOrderByCreatedAtAsc(Long orderId);

    @EntityGraph(attributePaths = {"order", "seller", "items", "items.product", "items.product.seller"})
    List<SubOrder> findByOrderIdInOrderByCreatedAtAsc(List<Long> orderIds);

    @EntityGraph(attributePaths = {"order", "seller", "items", "items.product", "items.product.seller"})
    List<SubOrder> findBySellerIdOrderByCreatedAtDesc(Long sellerId);

    Optional<SubOrder> findByIdAndSellerId(Long id, Long sellerId);

    Optional<SubOrder> findBySubOrderNumber(String subOrderNumber);
}
