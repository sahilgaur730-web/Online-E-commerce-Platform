package com.shopkart.repository;

import com.shopkart.entity.OrderTracking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface OrderTrackingRepository extends JpaRepository<OrderTracking, Long> {
    List<OrderTracking> findByOrderIdOrderByTimestampAsc(Long orderId);

    List<OrderTracking> findByOrderIdInOrderByTimestampAsc(List<Long> orderIds);
}
