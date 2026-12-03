package com.shopkart.service;

import com.shopkart.config.properties.ShopkartProperties;
import com.shopkart.dto.CreateOrderRequest;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.OrderItemDto;
import com.shopkart.dto.SubOrderDto;
import com.shopkart.entity.Address;
import com.shopkart.entity.CartItem;
import com.shopkart.entity.Order;
import com.shopkart.entity.OrderItem;
import com.shopkart.entity.OrderTracking;
import com.shopkart.entity.Product;
import com.shopkart.entity.SubOrder;
import com.shopkart.entity.User;
import com.shopkart.exception.BadRequestException;
import com.shopkart.exception.ResourceNotFoundException;
import com.shopkart.model.OrderStatus;
import com.shopkart.model.PaymentStatus;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.CartItemRepository;
import com.shopkart.repository.OrderItemRepository;
import com.shopkart.repository.OrderRepository;
import com.shopkart.repository.OrderTrackingRepository;
import com.shopkart.repository.SubOrderRepository;
import com.shopkart.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * Core checkout facade orchestrating order placement, inventory deduction, multi-seller
 * sub-order splitting, and post-commit invoice dispatch while delegating pricing, fulfillment
 * state transitions, and DTO mapping to {@link OrderPricingService}, {@link OrderFulfillmentService},
 * and {@link OrderMapper}.
 */
@Service
public class OrderService {

    private static final Logger log = LoggerFactory.getLogger(OrderService.class);

    private final OrderRepository orderRepository;
    private final OrderItemRepository orderItemRepository;
    private final OrderTrackingRepository orderTrackingRepository;
    private final SubOrderRepository subOrderRepository;
    private final CartItemRepository cartItemRepository;
    private final AddressRepository addressRepository;
    private final UserRepository userRepository;
    private final InventoryService inventoryService;
    private final NotificationService notificationService;
    private final AuditService auditService;
    private final FlashDealService flashDealService;
    private final AsyncInvoiceGeneratorService asyncInvoiceGeneratorService;
    private final IdempotencyService idempotencyService;
    private final PlatformTransactionManager transactionManager;
    private final OrderPricingService orderPricingService;
    private final OrderFulfillmentService orderFulfillmentService;
    private final OrderMapper orderMapper;

    @Autowired
    public OrderService(
            OrderRepository orderRepository,
            OrderItemRepository orderItemRepository,
            OrderTrackingRepository orderTrackingRepository,
            SubOrderRepository subOrderRepository,
            CartItemRepository cartItemRepository,
            AddressRepository addressRepository,
            UserRepository userRepository,
            InventoryService inventoryService,
            NotificationService notificationService,
            AuditService auditService,
            FlashDealService flashDealService,
            AsyncInvoiceGeneratorService asyncInvoiceGeneratorService,
            IdempotencyService idempotencyService,
            PlatformTransactionManager transactionManager,
            OrderPricingService orderPricingService,
            OrderFulfillmentService orderFulfillmentService,
            OrderMapper orderMapper) {
        this.orderRepository = orderRepository;
        this.orderItemRepository = orderItemRepository;
        this.orderTrackingRepository = orderTrackingRepository;
        this.subOrderRepository = subOrderRepository;
        this.cartItemRepository = cartItemRepository;
        this.addressRepository = addressRepository;
        this.userRepository = userRepository;
        this.inventoryService = inventoryService;
        this.notificationService = notificationService;
        this.auditService = auditService;
        this.flashDealService = flashDealService;
        this.asyncInvoiceGeneratorService = asyncInvoiceGeneratorService;
        this.idempotencyService = idempotencyService;
        this.transactionManager = transactionManager;
        this.orderPricingService = orderPricingService;
        this.orderFulfillmentService = orderFulfillmentService;
        this.orderMapper = orderMapper;
    }

    /**
     * Propagates dynamic pricing and order timeout configuration updates to delegate services.
     *
     * @param shopkartProperties configuration properties bean
     */
    @Autowired(required = false)
    public void setShopkartProperties(ShopkartProperties shopkartProperties) {
        if (orderPricingService != null) {
            orderPricingService.setShopkartProperties(shopkartProperties);
        }
        if (orderFulfillmentService != null) {
            orderFulfillmentService.setShopkartProperties(shopkartProperties);
        }
    }

    /**
     * Immutable pricing breakdown value object for checkout totals and GST computation.
     */
    public static class OrderPricing {
        public final BigDecimal originalTotal;
        public final BigDecimal discountTotal;
        public final BigDecimal deliveryFee;
        public final BigDecimal taxAmount;
        public final BigDecimal finalTotal;

        public OrderPricing(
                BigDecimal originalTotal,
                BigDecimal discountTotal,
                BigDecimal deliveryFee,
                BigDecimal taxAmount,
                BigDecimal finalTotal) {
            this.originalTotal = originalTotal;
            this.discountTotal = discountTotal;
            this.deliveryFee = deliveryFee;
            this.taxAmount = taxAmount;
            this.finalTotal = finalTotal;
        }
    }

    /**
     * Executes the checkout conversion workflow converting active cart items into a confirmed order.
     * <p>
     * Enforces transactional integrity: rolls back all operations if inventory or flash-deal deduction fails.
     * Checks idempotency key to prevent duplicate order generation and safely resolves concurrent
     * same-key retries. Schedules async invoice generation after transaction commit.
     * </p>
     *
     * @param userId buyer user ID
     * @param req order creation request containing shipping address ID and payment method
     * @return generated or cached {@link OrderDto}
     */
    public OrderDto createOrder(Long userId, CreateOrderRequest req) {
        String idemKey = req.getIdempotencyKey();
        boolean hasIdemKey = idemKey != null && !idemKey.isBlank() && idempotencyService != null;

        if (hasIdemKey) {
            Optional<OrderDto> existing = idempotencyService.getExistingOrder(userId, idemKey);
            if (existing.isPresent()) {
                log.info("Idempotent order match found for key [{}] user [{}], returning cached order [{}]",
                        idemKey, userId, existing.get().getOrderNumber());
                return existing.get();
            }
        }

        if (TransactionSynchronizationManager.isActualTransactionActive() || transactionManager == null) {
            return executeCreateOrder(userId, req);
        }

        try {
            TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
            return txTemplate.execute(status -> executeCreateOrder(userId, req));
        } catch (DataIntegrityViolationException | ObjectOptimisticLockingFailureException ex) {
            if (hasIdemKey) {
                Optional<OrderDto> raced = awaitExistingOrder(userId, idemKey);
                if (raced.isPresent()) {
                    log.info("Resolved concurrent idempotent order race for key [{}] user [{}]", idemKey, userId);
                    return raced.get();
                }
            }
            throw ex;
        }
    }

    private Optional<OrderDto> awaitExistingOrder(Long userId, String idemKey) {
        for (int attempt = 0; attempt < 20; attempt++) {
            Optional<OrderDto> existing = idempotencyService.getExistingOrder(userId, idemKey);
            if (existing.isPresent()) {
                return existing;
            }
            try {
                Thread.sleep(25);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        return idempotencyService.getExistingOrder(userId, idemKey);
    }

    private OrderDto executeCreateOrder(Long userId, CreateOrderRequest req) {
        User buyer = userRepository.findByIdForUpdate(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        if (req.getIdempotencyKey() != null && !req.getIdempotencyKey().isBlank() && idempotencyService != null) {
            Optional<OrderDto> existing = idempotencyService.getExistingOrder(userId, req.getIdempotencyKey());
            if (existing.isPresent()) {
                log.info("Idempotent order match found under lock for key [{}] user [{}], returning cached order [{}]",
                        req.getIdempotencyKey(), userId, existing.get().getOrderNumber());
                return existing.get();
            }
        }

        List<CartItem> cartItems = validateAndFetchCart(userId);
        Address address = validateAndFetchAddress(req.getAddressId(), userId);

        deductInventoryForCart(cartItems);

        OrderPricing pricing = calculateOrderPricing(cartItems);
        Order savedOrder = buildAndSaveOrder(buyer, address, req, pricing);
        List<OrderItem> orderItems = persistOrderItems(savedOrder, cartItems);
        List<SubOrder> subOrders = splitAndPersistVendorSubOrders(savedOrder, orderItems, buyer);

        recordOrderPlacementMilestones(savedOrder, buyer, subOrders);

        // Clear user cart upon successful order generation
        cartItemRepository.deleteByUserId(userId);

        schedulePostCommitInvoiceGeneration(savedOrder);

        OrderDto orderDto = toDto(savedOrder);
        if (req.getIdempotencyKey() != null && !req.getIdempotencyKey().isBlank() && idempotencyService != null) {
            idempotencyService.recordOrder(userId, req.getIdempotencyKey(), orderDto);
        }

        return orderDto;
    }

    private void schedulePostCommitInvoiceGeneration(Order savedOrder) {
        if (asyncInvoiceGeneratorService == null || savedOrder == null || savedOrder.getId() == null) {
            return;
        }
        Long orderId = savedOrder.getId();
        asyncInvoiceGeneratorService.registerOrderSnapshot(savedOrder);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            // Defer @Async execution until after commit so the worker thread never observes uncommitted state
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    asyncInvoiceGeneratorService.generateOrderInvoiceAsync(orderId);
                }

                @Override
                public void afterCompletion(int status) {
                    if (status != STATUS_COMMITTED) {
                        asyncInvoiceGeneratorService.clearOrderSnapshot(orderId);
                    }
                }
            });
        } else {
            asyncInvoiceGeneratorService.generateOrderInvoiceAsync(orderId);
        }
    }

    private List<CartItem> validateAndFetchCart(Long userId) {
        List<CartItem> cartItems = cartItemRepository.findByUserIdOrderByCreatedAtDesc(userId);
        if (cartItems.isEmpty()) {
            throw new BadRequestException("Your cart is empty. Add products before placing an order.");
        }
        return cartItems;
    }

    private Address validateAndFetchAddress(Long addressId, Long userId) {
        return addressRepository.findByIdAndUserId(addressId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Shipping address not found"));
    }

    private void deductInventoryForCart(List<CartItem> cartItems) {
        // Deterministically sort cart items by product ID ascending to avoid lock-order deadlocks
        List<CartItem> sortedItems = new ArrayList<>(cartItems);
        sortedItems.sort(Comparator.comparing(item -> item.getProduct().getId()));
        for (CartItem cartItem : sortedItems) {
            inventoryService.deductStock(cartItem.getProduct().getId(), cartItem.getQuantity());
            flashDealService.recordPurchase(cartItem.getProduct().getId(), cartItem.getQuantity());
        }
    }

    /**
     * Delegates cart pricing, delivery fee, and tax calculation to {@link OrderPricingService}.
     *
     * @param cartItems active cart items
     * @return computed {@link OrderPricing}
     */
    public OrderPricing calculateOrderPricing(List<CartItem> cartItems) {
        return orderPricingService.calculateOrderPricing(cartItems);
    }

    private Order buildAndSaveOrder(User buyer, Address address, CreateOrderRequest req, OrderPricing pricing) {
        String orderNumber = "OD" + System.currentTimeMillis() + (int) (Math.random() * 900 + 100);
        String trackingNumber = "SK" + (100000000L + (long) (Math.random() * 900000000L));

        Order order = new Order();
        order.setOrderNumber(orderNumber);
        order.setBuyer(buyer);
        order.setTotalAmount(pricing.originalTotal);
        order.setDiscountAmount(pricing.discountTotal);
        order.setDeliveryFee(pricing.deliveryFee);
        order.setTaxAmount(pricing.taxAmount);
        order.setFinalAmount(pricing.finalTotal);
        order.setPaymentMethod(req.getPaymentMethod().toUpperCase());
        order.setPaymentStatus(PaymentStatus.PENDING);
        order.setOrderStatus(OrderStatus.PLACED);
        order.setTrackingNumber(trackingNumber);

        String addressSnapshot = String.format("%s, Phone: %s, %s, %s, %s - %s (%s)",
                address.getFullName(),
                address.getPhone(),
                address.getStreetAddress(),
                address.getCity(),
                address.getState(),
                address.getPincode(),
                address.getAddressType());
        order.setShippingAddressSnapshot(addressSnapshot);

        return orderRepository.save(order);
    }

    private List<OrderItem> persistOrderItems(Order savedOrder, List<CartItem> cartItems) {
        List<OrderItem> orderItems = new ArrayList<>();
        for (CartItem cartItem : cartItems) {
            Product p = cartItem.getProduct();
            String img = (p.getImages() != null && !p.getImages().isEmpty())
                    ? p.getImages().get(0).getImageUrl()
                    : "";
            BigDecimal sub = p.getPrice().multiply(BigDecimal.valueOf(cartItem.getQuantity()));

            OrderItem orderItem = new OrderItem(
                    savedOrder,
                    p,
                    p.getTitle(),
                    img,
                    p.getPrice(),
                    cartItem.getQuantity(),
                    sub
            );
            orderItems.add(orderItem);
        }
        orderItemRepository.saveAll(orderItems);
        savedOrder.setItems(orderItems);
        return orderItems;
    }

    private List<SubOrder> splitAndPersistVendorSubOrders(Order savedOrder, List<OrderItem> orderItems, User buyer) {
        Map<Long, List<OrderItem>> itemsBySellerId = new LinkedHashMap<>();
        for (OrderItem item : orderItems) {
            Long sellerId = (item.getProduct() != null && item.getProduct().getSeller() != null)
                    ? item.getProduct().getSeller().getId()
                    : null;
            itemsBySellerId.computeIfAbsent(sellerId, k -> new ArrayList<>()).add(item);
        }

        List<SubOrder> subOrders = new ArrayList<>();
        int pkgIndex = 1;
        for (Map.Entry<Long, List<OrderItem>> entry : itemsBySellerId.entrySet()) {
            Long sId = entry.getKey();
            List<OrderItem> sItems = entry.getValue();
            User seller = null;
            if (sId != null) {
                seller = userRepository.findById(sId).orElse(null);
            }
            if (seller == null && !sItems.isEmpty() && sItems.get(0).getProduct() != null) {
                seller = sItems.get(0).getProduct().getSeller();
            }
            if (seller == null) {
                seller = buyer;
            }

            BigDecimal sSubtotal = sItems.stream()
                    .map(OrderItem::getSubtotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);

            String subOrderNum = savedOrder.getOrderNumber() + "-PKG" + pkgIndex;
            String pkgTrackingNum = "PKG" + (10000000L + (long) (Math.random() * 90000000L));

            SubOrder subOrder = new SubOrder(savedOrder, seller, subOrderNum, sSubtotal, pkgTrackingNum);
            SubOrder savedSubOrder = subOrderRepository.save(subOrder);

            for (OrderItem item : sItems) {
                item.setSubOrder(savedSubOrder);
            }
            orderItemRepository.saveAll(sItems);
            savedSubOrder.setItems(sItems);
            subOrders.add(savedSubOrder);
            pkgIndex++;
        }
        savedOrder.setSubOrders(subOrders);
        return subOrders;
    }

    private void recordOrderPlacementMilestones(Order savedOrder, User buyer, List<SubOrder> subOrders) {
        OrderTracking tracking = new OrderTracking(
                savedOrder,
                OrderStatus.PLACED,
                "Order Placed",
                "Your order " + savedOrder.getOrderNumber() + " with " + subOrders.size()
                        + " package(s) has been successfully placed on ShopKart."
        );
        orderTrackingRepository.save(tracking);

        notificationService.notifyUser(
                buyer,
                "Order Placed Successfully",
                "Your order " + savedOrder.getOrderNumber() + " for \u20B9"
                        + savedOrder.getFinalAmount() + " has been placed.",
                "ORDER"
        );
        auditService.log("ORDER_PLACED", buyer.getEmail(),
                "Placed order " + savedOrder.getOrderNumber() + " total \u20B9" + savedOrder.getFinalAmount(),
                "ORDER", savedOrder.getId());
    }

    /**
     * Retrieves all orders placed by the specified user using batch DTO mapping.
     *
     * @param userId buyer user primary key ID
     * @return list of {@link OrderDto}
     */
    @Transactional(readOnly = true)
    public List<OrderDto> getOrdersByUser(Long userId) {
        return orderMapper.toDtoList(orderRepository.findByBuyerIdOrderByCreatedAtDesc(userId));
    }

    /**
     * Retrieves an order by ID with ownership verification.
     *
     * @param orderId order primary key ID
     * @param userId requesting user ID
     * @param isAdmin true if requester has ADMIN role
     * @param isSeller true if requester has SELLER role
     * @return {@link OrderDto}
     */
    @Transactional(readOnly = true)
    public OrderDto getOrderById(Long orderId, Long userId, boolean isAdmin, boolean isSeller) {
        Order order = orderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Order not found: " + orderId));

        if (isAdmin || order.getBuyer().getId().equals(userId)) {
            return toDto(order);
        }

        if (isSeller) {
            boolean containsSellerItems = order.getItems().stream()
                    .anyMatch(item -> item.getProduct() != null
                            && item.getProduct().getSeller() != null
                            && item.getProduct().getSeller().getId().equals(userId));
            if (containsSellerItems) {
                return toDto(order);
            }
        }

        throw new AccessDeniedException("Unauthorized access to this order");
    }

    /**
     * Convenience overload checking buyer or privileged admin ownership.
     *
     * @param orderId order primary key ID
     * @param userId requesting user ID
     * @param hasPrivileges true if requester has admin privileges
     * @return {@link OrderDto}
     */
    @Transactional(readOnly = true)
    public OrderDto getOrderById(Long orderId, Long userId, boolean hasPrivileges) {
        return getOrderById(orderId, userId, hasPrivileges, false);
    }

    /**
     * Retrieves all orders containing products owned by the specified seller using batch DTO mapping.
     *
     * @param sellerId seller user ID
     * @return distinct list of {@link OrderDto}
     */
    @Transactional(readOnly = true)
    public List<OrderDto> getOrdersBySeller(Long sellerId) {
        return orderMapper.toDtoList(orderRepository.findOrdersBySellerId(sellerId));
    }

    /**
     * Retrieves vendor sub-orders assigned to the specified seller.
     *
     * @param sellerId seller user ID
     * @return list of {@link SubOrderDto}
     */
    @Transactional(readOnly = true)
    public List<SubOrderDto> getSubOrdersBySeller(Long sellerId) {
        return subOrderRepository.findBySellerIdOrderByCreatedAtDesc(sellerId).stream()
                .map(this::toSubOrderDto)
                .collect(Collectors.toList());
    }

    /**
     * Retrieves sub-orders for a specific master order with authorization check.
     *
     * @param orderId master order ID
     * @param userId requesting user ID
     * @param isAdmin true if admin
     * @param isSeller true if seller
     * @return list of {@link SubOrderDto}
     */
    @Transactional(readOnly = true)
    public List<SubOrderDto> getSubOrdersByOrderId(Long orderId, Long userId, boolean isAdmin, boolean isSeller) {
        Order order = orderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Order not found: " + orderId));

        if (isAdmin || order.getBuyer().getId().equals(userId)) {
            return subOrderRepository.findByOrderIdOrderByCreatedAtAsc(orderId).stream()
                    .map(this::toSubOrderDto)
                    .collect(Collectors.toList());
        }

        if (isSeller) {
            List<SubOrderDto> sellerSubOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(orderId).stream()
                    .filter(so -> so.getSeller() != null && so.getSeller().getId().equals(userId))
                    .map(this::toSubOrderDto)
                    .collect(Collectors.toList());
            if (!sellerSubOrders.isEmpty()) {
                return sellerSubOrders;
            }
        }

        throw new AccessDeniedException("Unauthorized access to sub-orders");
    }

    /**
     * Convenience overload retrieving sub-orders with admin privilege flag.
     *
     * @param orderId master order ID
     * @param userId requesting user ID
     * @param hasPrivileges true if admin
     * @return list of {@link SubOrderDto}
     */
    @Transactional(readOnly = true)
    public List<SubOrderDto> getSubOrdersByOrderId(Long orderId, Long userId, boolean hasPrivileges) {
        return getSubOrdersByOrderId(orderId, userId, hasPrivileges, false);
    }

    /**
     * Retrieves all platform orders with pagination using batch DTO mapping.
     *
     * @param pageable pagination parameters
     * @return paged {@link OrderDto}
     */
    @Transactional(readOnly = true)
    public Page<OrderDto> getAllOrders(Pageable pageable) {
        return orderMapper.toDtoPage(orderRepository.findAllByOrderByCreatedAtDesc(pageable));
    }

    /**
     * Updates overall order status via {@link OrderFulfillmentService}.
     *
     * @param orderId order primary key ID
     * @param newStatus target {@link OrderStatus}
     * @param note optional cancellation or tracking note
     * @param updaterEmail email of the authenticated user performing the status update
     * @return updated {@link OrderDto}
     */
    @Transactional
    public OrderDto updateOrderStatus(Long orderId, OrderStatus newStatus, String note, String updaterEmail) {
        return orderFulfillmentService.updateOrderStatus(orderId, newStatus, note, updaterEmail);
    }

    /**
     * Updates a seller sub-order package status via {@link OrderFulfillmentService}.
     *
     * @param subOrderId package / sub-order primary key ID
     * @param newStatus target status
     * @param note optional note or tracking description
     * @param updaterEmail email of authenticated seller or admin
     * @return updated {@link SubOrderDto}
     */
    @Transactional
    public SubOrderDto updateSubOrderStatus(Long subOrderId, OrderStatus newStatus, String note, String updaterEmail) {
        return orderFulfillmentService.updateSubOrderStatus(subOrderId, newStatus, note, updaterEmail);
    }

    /**
     * Cancels an order and restores stock via {@link OrderFulfillmentService}.
     *
     * @param orderId order primary key ID
     * @param userId requesting buyer user ID
     * @param reason cancellation reason string
     * @param isAdmin true if admin
     * @return updated {@link OrderDto}
     */
    @Transactional
    public OrderDto cancelOrder(Long orderId, Long userId, String reason, boolean isAdmin) {
        return orderFulfillmentService.cancelOrder(orderId, userId, reason, isAdmin);
    }

    /**
     * Maps a {@link SubOrder} entity via {@link OrderMapper}.
     *
     * @param s sub-order entity
     * @return {@link SubOrderDto}
     */
    public SubOrderDto toSubOrderDto(SubOrder s) {
        return orderMapper.toSubOrderDto(s);
    }

    /**
     * Maps an {@link OrderItem} entity via {@link OrderMapper}.
     *
     * @param i order item entity
     * @return {@link OrderItemDto}
     */
    public OrderItemDto toOrderItemDto(OrderItem i) {
        return orderMapper.toOrderItemDto(i);
    }

    /**
     * Maps an {@link Order} entity via {@link OrderMapper}.
     *
     * @param o order entity
     * @return {@link OrderDto}
     */
    public OrderDto toDto(Order o) {
        return orderMapper.toDto(o);
    }

    /**
     * Cancels unpaid non-COD orders past the pending payment timeout via {@link OrderFulfillmentService}.
     *
     * @return count of expired orders cancelled
     */
    public int cancelExpiredPendingOrders() {
        return orderFulfillmentService.cancelExpiredPendingOrders();
    }
}
