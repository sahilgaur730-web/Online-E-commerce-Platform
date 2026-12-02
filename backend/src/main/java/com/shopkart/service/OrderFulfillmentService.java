package com.shopkart.service;

import com.shopkart.config.properties.ShopkartProperties;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.SubOrderDto;
import com.shopkart.entity.Order;
import com.shopkart.entity.OrderItem;
import com.shopkart.entity.OrderTracking;
import com.shopkart.entity.PaymentTransaction;
import com.shopkart.entity.SubOrder;
import com.shopkart.entity.User;
import com.shopkart.exception.BadRequestException;
import com.shopkart.exception.ResourceNotFoundException;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.model.Role;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.OrderTrackingRepository;
import com.shopkart.repository.PaymentTransactionRepository;
import com.shopkart.repository.SubOrderRepository;
import com.shopkart.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;

/**
 * Domain service managing post-checkout order fulfillment state machines, package/sub-order
 * progression, deterministic inventory restoration on cancellation, and unpaid order expiration.
 */
@Service
public class OrderFulfillmentService {

    private static final Logger log = LoggerFactory.getLogger(OrderFulfillmentService.class);

    private final OrderRepository orderRepository;
    private final OrderTrackingRepository orderTrackingRepository;
    private final SubOrderRepository subOrderRepository;
    private final UserRepository userRepository;
    private final InventoryService inventoryService;
    private final NotificationService notificationService;
    private final AuditService auditService;
    private final PaymentTransactionRepository paymentTransactionRepository;
    private final PlatformTransactionManager transactionManager;
    private final OrderMapper orderMapper;

    @Value("${shopkart.orders.pending-timeout-minutes:15}")
    private long pendingTimeoutMinutes = 15;

    public OrderFulfillmentService(
            OrderRepository orderRepository,
            OrderTrackingRepository orderTrackingRepository,
            SubOrderRepository subOrderRepository,
            UserRepository userRepository,
            InventoryService inventoryService,
            NotificationService notificationService,
            AuditService auditService,
            PaymentTransactionRepository paymentTransactionRepository,
            PlatformTransactionManager transactionManager,
            OrderMapper orderMapper) {
        this.orderRepository = orderRepository;
        this.orderTrackingRepository = orderTrackingRepository;
        this.subOrderRepository = subOrderRepository;
        this.userRepository = userRepository;
        this.inventoryService = inventoryService;
        this.notificationService = notificationService;
        this.auditService = auditService;
        this.paymentTransactionRepository = paymentTransactionRepository;
        this.transactionManager = transactionManager;
        this.orderMapper = orderMapper;
    }

    @Autowired(required = false)
    public void setShopkartProperties(ShopkartProperties shopkartProperties) {
        if (shopkartProperties != null && shopkartProperties.getOrders() != null) {
            this.pendingTimeoutMinutes = shopkartProperties.getOrders().getPendingTimeoutMinutes();
        }
    }

    /**
     * Updates overall order status according to strict finite state machine progression:
     * PLACED -> CONFIRMED -> SHIPPED -> OUT_FOR_DELIVERY -> DELIVERED, or CANCELLED.
     *
     * @param orderId order primary key ID
     * @param newStatus target {@link OrderStatus}
     * @param note optional cancellation or tracking note
     * @param updaterEmail email of the authenticated seller or administrator
     * @return updated {@link OrderDto}
     */
    @Transactional
    public OrderDto updateOrderStatus(Long orderId, OrderStatus newStatus, String note, String updaterEmail) {
        Order order = orderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Order not found: " + orderId));

        User updater = userRepository.findByEmail(updaterEmail)
                .orElseThrow(() -> new BadRequestException("Updater user not found: " + updaterEmail));

        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(orderId);

        if (updater.getRole() != Role.ADMIN) {
            if (updater.getRole() == Role.SELLER) {
                boolean ownsItem = order.getItems() != null && order.getItems().stream().anyMatch(item ->
                        item.getProduct() != null && item.getProduct().getSeller() != null
                                && item.getProduct().getSeller().getId().equals(updater.getId())
                );
                if (!ownsItem) {
                    throw new AccessDeniedException("Seller does not own any products in this order");
                }
            } else {
                throw new AccessDeniedException("Unauthorized to update order status");
            }
        }

        OrderStatus currentStatus = order.getOrderStatus();
        validateStatusTransition(currentStatus, newStatus, "Order");

        if (newStatus == OrderStatus.CANCELLED) {
            restoreInventoryDeterministically(order.getItems());
            if (order.getPaymentStatus() == PaymentStatus.PAID) {
                order.setPaymentStatus(PaymentStatus.REFUNDED);
            }
            order.setCancellationReason(note != null ? note : "Cancelled by admin/seller");
        }

        order.setOrderStatus(newStatus);
        order.setUpdatedAt(LocalDateTime.now());
        if (newStatus == OrderStatus.DELIVERED && "COD".equalsIgnoreCase(order.getPaymentMethod())) {
            order.setPaymentStatus(PaymentStatus.PAID);
        }
        Order saved = orderRepository.save(order);

        for (SubOrder so : subOrders) {
            if (updater.getRole() == Role.ADMIN
                    || (so.getSeller() != null && so.getSeller().getId().equals(updater.getId()))) {
                so.setStatus(newStatus);
                if (newStatus == OrderStatus.CANCELLED) {
                    so.setCancellationReason(note != null && !note.isBlank() ? note : "Cancelled by admin/seller");
                }
                so.setUpdatedAt(LocalDateTime.now());
            }
        }
        if (!subOrders.isEmpty()) {
            subOrderRepository.saveAll(subOrders);
        }

        String title = formatStatusTitle(newStatus);
        String desc = (note != null && !note.isBlank()) ? note : "Order status updated to " + title;
        orderTrackingRepository.save(new OrderTracking(saved, newStatus, title, desc));

        notificationService.notifyUser(
                order.getBuyer(),
                "Order Update: " + title,
                "Your order " + order.getOrderNumber() + " is now " + title + ".",
                "ORDER"
        );
        auditService.log("ORDER_STATUS_CHANGED", updaterEmail,
                "Changed order " + order.getOrderNumber() + " from " + currentStatus + " to " + newStatus,
                "ORDER", saved.getId());

        return orderMapper.toDto(saved);
    }

    /**
     * Updates the status of an individual seller's sub-order package and recalculates master order status.
     *
     * @param subOrderId package / sub-order primary key ID
     * @param newStatus target status
     * @param note optional note or tracking description
     * @param updaterEmail email of authenticated seller or admin
     * @return updated {@link SubOrderDto}
     */
    @Transactional
    public SubOrderDto updateSubOrderStatus(Long subOrderId, OrderStatus newStatus, String note, String updaterEmail) {
        SubOrder subOrder = subOrderRepository.findById(subOrderId)
                .orElseThrow(() -> new ResourceNotFoundException("Package / Sub-order not found: " + subOrderId));

        User updater = userRepository.findByEmail(updaterEmail)
                .orElseThrow(() -> new BadRequestException("Updater user not found: " + updaterEmail));

        boolean isAdmin = updater.getRole() == Role.ADMIN;
        boolean isOwnerSeller = subOrder.getSeller() != null && subOrder.getSeller().getId().equals(updater.getId());

        if (!isAdmin && !isOwnerSeller) {
            throw new AccessDeniedException("You do not have permission to manage this package");
        }

        OrderStatus currentStatus = subOrder.getStatus();
        validateStatusTransition(currentStatus, newStatus, "Package");

        if (newStatus == OrderStatus.CANCELLED) {
            restoreInventoryDeterministically(subOrder.getItems());
            subOrder.setCancellationReason(note != null && !note.isBlank() ? note : "Cancelled by seller/admin");
        }

        subOrder.setStatus(newStatus);
        subOrder.setUpdatedAt(LocalDateTime.now());
        SubOrder savedSubOrder = subOrderRepository.save(subOrder);

        Order order = subOrder.getOrder();
        String sellerName = (subOrder.getSeller() != null && subOrder.getSeller().getStoreName() != null)
                ? subOrder.getSeller().getStoreName()
                : (subOrder.getSeller() != null ? subOrder.getSeller().getName() : "Seller");
        String trackingTitle = "Package " + subOrder.getSubOrderNumber() + " " + formatStatusTitle(newStatus);
        String trackingDesc = (note != null && !note.isBlank())
                ? note
                : "Package from " + sellerName + " is now " + formatStatusTitle(newStatus);

        orderTrackingRepository.save(new OrderTracking(order, newStatus, trackingTitle, trackingDesc));

        recalculateMasterOrderStatus(order);
        order.setUpdatedAt(LocalDateTime.now());
        orderRepository.save(order);

        auditService.log("PACKAGE_STATUS_UPDATED", updaterEmail,
                "Updated package " + subOrder.getSubOrderNumber() + " to " + newStatus,
                "SUB_ORDER", savedSubOrder.getId());

        return orderMapper.toSubOrderDto(savedSubOrder);
    }

    /**
     * Cancels an order, restocks inventory in deterministic product-ID order, updates payment status
     * to REFUNDED if paid, and logs tracking and audit records.
     *
     * @param orderId order primary key ID
     * @param userId requesting buyer user ID
     * @param reason cancellation reason string
     * @param isAdmin true if admin
     * @return updated {@link OrderDto}
     */
    @Transactional
    public OrderDto cancelOrder(Long orderId, Long userId, String reason, boolean isAdmin) {
        Order order = orderRepository.findByIdForUpdate(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Order not found: " + orderId));

        if (!isAdmin && !order.getBuyer().getId().equals(userId)) {
            throw new AccessDeniedException("Unauthorized to cancel this order");
        }

        if (order.getOrderStatus() == OrderStatus.SHIPPED
                || order.getOrderStatus() == OrderStatus.OUT_FOR_DELIVERY
                || order.getOrderStatus() == OrderStatus.DELIVERED) {
            throw new BadRequestException("Order cannot be cancelled once shipped. You may initiate a return after delivery.");
        }

        if (order.getOrderStatus() == OrderStatus.CANCELLED) {
            throw new BadRequestException("Order is already cancelled");
        }

        restoreInventoryDeterministically(order.getItems());

        if (order.getPaymentStatus() == PaymentStatus.PAID) {
            order.setPaymentStatus(PaymentStatus.REFUNDED);
        }
        order.setOrderStatus(OrderStatus.CANCELLED);
        order.setCancellationReason(reason != null ? reason : "Cancelled by customer");
        order.setUpdatedAt(LocalDateTime.now());
        Order saved = orderRepository.save(order);

        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(orderId);
        for (SubOrder so : subOrders) {
            so.setStatus(OrderStatus.CANCELLED);
            so.setCancellationReason(reason != null ? reason : "Order cancelled by customer");
            so.setUpdatedAt(LocalDateTime.now());
        }
        subOrderRepository.saveAll(subOrders);

        orderTrackingRepository.save(new OrderTracking(
                saved,
                OrderStatus.CANCELLED,
                "Order Cancelled",
                order.getCancellationReason()
        ));

        notificationService.notifyUser(
                order.getBuyer(),
                "Order Cancelled",
                "Your order " + order.getOrderNumber() + " has been cancelled.",
                "ORDER"
        );
        auditService.log("ORDER_CANCELLED", order.getBuyer().getEmail(),
                "Cancelled order " + order.getOrderNumber() + ". Reason: " + order.getCancellationReason(),
                "ORDER", saved.getId());

        return orderMapper.toDto(saved);
    }

    /**
     * Cancels unpaid non-COD orders that have remained in {@code PLACED} status past the configured
     * pending payment timeout, restoring product inventory and updating sub-orders.
     *
     * @return count of expired orders cancelled
     */
    public int cancelExpiredPendingOrders() {
        LocalDateTime cutoff = LocalDateTime.now().minusMinutes(pendingTimeoutMinutes);
        List<Long> expiredOrderIds = orderRepository.findExpiredUnpaidOrderIds(
                OrderStatus.PLACED,
                List.of(PaymentStatus.PENDING, PaymentStatus.FAILED),
                cutoff
        );

        int cancelledCount = 0;
        String reason = "Payment timeout: order automatically cancelled after " + pendingTimeoutMinutes + " minutes";

        for (Long orderId : expiredOrderIds) {
            try {
                boolean cancelled;
                if (TransactionSynchronizationManager.isActualTransactionActive() || transactionManager == null) {
                    cancelled = cancelSingleExpiredOrder(orderId, reason);
                } else {
                    // Isolate each order expiry in REQUIRES_NEW so one failure does not roll back other expired orders
                    TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
                    txTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
                    cancelled = Boolean.TRUE.equals(txTemplate.execute(status -> cancelSingleExpiredOrder(orderId, reason)));
                }
                if (cancelled) {
                    cancelledCount++;
                }
            } catch (Exception ex) {
                log.error("Failed to auto-cancel expired pending order {}: {}", orderId, ex.getMessage(), ex);
            }
        }

        if (cancelledCount > 0) {
            log.info("Auto-cancelled {} expired pending order(s) older than {} minutes", cancelledCount, pendingTimeoutMinutes);
        }
        return cancelledCount;
    }

    private boolean cancelSingleExpiredOrder(Long orderId, String reason) {
        Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
        if (order == null
                || order.getOrderStatus() != OrderStatus.PLACED
                || (order.getPaymentStatus() != PaymentStatus.PENDING && order.getPaymentStatus() != PaymentStatus.FAILED)
                || "COD".equalsIgnoreCase(order.getPaymentMethod())) {
            return false;
        }

        restoreInventoryDeterministically(order.getItems());

        order.setOrderStatus(OrderStatus.CANCELLED);
        order.setCancellationReason(reason);
        order.setUpdatedAt(LocalDateTime.now());
        orderRepository.save(order);

        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(order.getId());
        for (SubOrder so : subOrders) {
            if (so.getStatus() != OrderStatus.CANCELLED) {
                so.setStatus(OrderStatus.CANCELLED);
                so.setCancellationReason(reason);
                so.setUpdatedAt(LocalDateTime.now());
            }
        }
        if (!subOrders.isEmpty()) {
            subOrderRepository.saveAll(subOrders);
        }

        if (paymentTransactionRepository != null) {
            List<PaymentTransaction> pendingTxns =
                    paymentTransactionRepository.findByOrderIdAndStatus(order.getId(), PaymentStatus.PENDING);
            for (PaymentTransaction pt : pendingTxns) {
                pt.setStatus(PaymentStatus.FAILED);
                pt.setFailureReason(reason);
                pt.setUpdatedAt(LocalDateTime.now());
            }
            if (!pendingTxns.isEmpty()) {
                paymentTransactionRepository.saveAll(pendingTxns);
            }
        }

        orderTrackingRepository.save(new OrderTracking(order, OrderStatus.CANCELLED, "Order Expired", reason));
        if (order.getBuyer() != null) {
            notificationService.notifyUser(
                    order.getBuyer(),
                    "Order Expired",
                    "Your unpaid order " + order.getOrderNumber() + " was automatically cancelled after "
                            + pendingTimeoutMinutes + " minutes.",
                    "ORDER"
            );
            auditService.log("ORDER_AUTO_CANCELLED", "SYSTEM",
                    "Auto-cancelled expired order " + order.getOrderNumber() + " after " + pendingTimeoutMinutes + " minutes",
                    "ORDER", order.getId());
        }
        return true;
    }

    private void restoreInventoryDeterministically(List<OrderItem> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        // Sort by productId ASC so concurrent cancellations/restocks acquire product row updates in a fixed order
        List<OrderItem> sortedItems = items.stream()
                .filter(item -> item.getProduct() != null && item.getProduct().getId() != null)
                .sorted(Comparator.comparing(item -> item.getProduct().getId()))
                .toList();
        for (OrderItem item : sortedItems) {
            inventoryService.restoreStock(item.getProduct().getId(), item.getQuantity());
        }
    }

    private void validateStatusTransition(OrderStatus currentStatus, OrderStatus newStatus, String subject) {
        String subjectLower = subject.toLowerCase();
        String plural = "Order".equals(subject) ? "orders" : "packages";

        if (currentStatus == OrderStatus.DELIVERED) {
            throw new BadRequestException(subject + " is already DELIVERED and cannot change status");
        }
        if (currentStatus == OrderStatus.CANCELLED) {
            throw new BadRequestException(subject + " is CANCELLED and cannot change status");
        }
        if (newStatus == OrderStatus.PLACED) {
            throw new BadRequestException("Cannot rewind " + subjectLower + " status back to PLACED");
        }
        if (newStatus == OrderStatus.CANCELLED
                && (currentStatus == OrderStatus.SHIPPED || currentStatus == OrderStatus.OUT_FOR_DELIVERY)) {
            throw new BadRequestException(subject + " cannot be cancelled once shipped or out for delivery");
        }
        if (newStatus == OrderStatus.CONFIRMED && currentStatus != OrderStatus.PLACED) {
            throw new BadRequestException("Only PLACED " + plural + " can be CONFIRMED");
        }
        if (newStatus == OrderStatus.SHIPPED && currentStatus != OrderStatus.CONFIRMED) {
            throw new BadRequestException(subject + " must be CONFIRMED before shipping");
        }
        if (newStatus == OrderStatus.OUT_FOR_DELIVERY && currentStatus != OrderStatus.SHIPPED) {
            throw new BadRequestException(subject + " must be SHIPPED before out for delivery");
        }
        if (newStatus == OrderStatus.DELIVERED && currentStatus != OrderStatus.OUT_FOR_DELIVERY) {
            throw new BadRequestException(subject + " must be OUT_FOR_DELIVERY before delivered");
        }
    }

    private void recalculateMasterOrderStatus(Order order) {
        List<SubOrder> allPackages = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(order.getId());
        List<SubOrder> activePackages = allPackages.stream()
                .filter(p -> p.getStatus() != OrderStatus.CANCELLED)
                .collect(Collectors.toList());

        if (activePackages.isEmpty()) {
            order.setOrderStatus(OrderStatus.CANCELLED);
            order.setCancellationReason("All packages in this order were cancelled");
            if (order.getPaymentStatus() == PaymentStatus.PAID) {
                order.setPaymentStatus(PaymentStatus.REFUNDED);
            }
            return;
        }

        boolean allDelivered = activePackages.stream().allMatch(p -> p.getStatus() == OrderStatus.DELIVERED);
        boolean allOutOrDelivered = activePackages.stream().allMatch(
                p -> p.getStatus() == OrderStatus.OUT_FOR_DELIVERY || p.getStatus() == OrderStatus.DELIVERED);
        boolean anyShippedOrOut = activePackages.stream().anyMatch(
                p -> p.getStatus() == OrderStatus.SHIPPED
                        || p.getStatus() == OrderStatus.OUT_FOR_DELIVERY
                        || p.getStatus() == OrderStatus.DELIVERED);
        boolean allConfirmedOrHigher = activePackages.stream().allMatch(p -> p.getStatus() != OrderStatus.PLACED);

        if (allDelivered) {
            order.setOrderStatus(OrderStatus.DELIVERED);
            if ("COD".equalsIgnoreCase(order.getPaymentMethod())) {
                order.setPaymentStatus(PaymentStatus.PAID);
            }
        } else if (allOutOrDelivered) {
            order.setOrderStatus(OrderStatus.OUT_FOR_DELIVERY);
        } else if (anyShippedOrOut) {
            order.setOrderStatus(OrderStatus.SHIPPED);
        } else if (allConfirmedOrHigher) {
            order.setOrderStatus(OrderStatus.CONFIRMED);
        } else {
            order.setOrderStatus(OrderStatus.PLACED);
        }
    }

    private String formatStatusTitle(OrderStatus status) {
        switch (status) {
            case PLACED:
                return "Order Placed";
            case CONFIRMED:
                return "Order Confirmed";
            case SHIPPED:
                return "Shipped";
            case OUT_FOR_DELIVERY:
                return "Out for Delivery";
            case DELIVERED:
                return "Delivered";
            case CANCELLED:
                return "Cancelled";
            default:
                return status.name();
        }
    }
}
