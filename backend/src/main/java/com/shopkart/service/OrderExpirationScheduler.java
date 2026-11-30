package com.shopkart.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Periodic background job that expires unpaid online orders after 15 minutes
 * and restores their reserved inventory stock.
 */
@Component
public class OrderExpirationScheduler {

    private static final Logger log = LoggerFactory.getLogger(OrderExpirationScheduler.class);

    private final OrderService orderService;

    public OrderExpirationScheduler(OrderService orderService) {
        this.orderService = orderService;
    }

    @Scheduled(fixedDelayString = "${shopkart.orders.cleanup-interval-ms:60000}")
    public int cancelExpiredPendingOrders() {
        try {
            return orderService.cancelExpiredPendingOrders();
        } catch (Exception ex) {
            log.error("Failed during scheduled cancellation of expired pending orders: {}", ex.getMessage(), ex);
            return 0;
        }
    }
}
