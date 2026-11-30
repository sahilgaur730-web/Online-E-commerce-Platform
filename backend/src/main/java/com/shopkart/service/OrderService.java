package com.shopkart.service;

import com.shopkart.exception.BadRequestException;
import com.shopkart.exception.ResourceNotFoundException;
import com.shopkart.dto.*;
import com.shopkart.entity.*;
import com.shopkart.model.*;
import com.shopkart.repository.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Core business service managing order lifecycles, checkout workflows, inventory deduction,
 * multi-seller sub-order splitting, and status state machine transitions.
 * <p>
 * Ensures transactional boundaries ({@code @Transactional(rollbackFor = Exception.class)})
 * across cart validation, inventory deduction, sub-order partitioning, and milestone logging.
 * Supports idempotency protection to prevent duplicate orders and double stock deduction.
 * </p>
 */
@Service
public class OrderService {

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
    private final PaymentTransactionRepository paymentTransactionRepository;
    private final PlatformTransactionManager transactionManager;
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(OrderService.class);

    @Value("${shopkart.pricing.tax-rate:0.18}")
    private BigDecimal taxRate = new BigDecimal("0.18");

    @Value("${shopkart.pricing.tax-inclusive:true}")
    private boolean taxInclusive = true;

    @Value("${shopkart.orders.pending-timeout-minutes:15}")
    private long pendingTimeoutMinutes = 15;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setShopkartProperties(com.shopkart.config.properties.ShopkartProperties shopkartProperties) {
        if (shopkartProperties != null) {
            if (shopkartProperties.getPricing() != null) {
                this.taxRate = BigDecimal.valueOf(shopkartProperties.getPricing().getTaxRate());
                this.taxInclusive = shopkartProperties.getPricing().isTaxInclusive();
            }
            if (shopkartProperties.getOrders() != null) {
                this.pendingTimeoutMinutes = shopkartProperties.getOrders().getPendingTimeoutMinutes();
            }
        }
    }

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
            AsyncInvoiceGeneratorService asyncInvoiceGeneratorService) {
        this(orderRepository, orderItemRepository, orderTrackingRepository, subOrderRepository,
             cartItemRepository, addressRepository, userRepository, inventoryService,
             notificationService, auditService, flashDealService, asyncInvoiceGeneratorService, null, null, null);
    }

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
            IdempotencyService idempotencyService) {
        this(orderRepository, orderItemRepository, orderTrackingRepository, subOrderRepository,
             cartItemRepository, addressRepository, userRepository, inventoryService,
             notificationService, auditService, flashDealService, asyncInvoiceGeneratorService,
             idempotencyService, null, null);
    }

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
            PaymentTransactionRepository paymentTransactionRepository) {
        this(orderRepository, orderItemRepository, orderTrackingRepository, subOrderRepository,
             cartItemRepository, addressRepository, userRepository, inventoryService,
             notificationService, auditService, flashDealService, asyncInvoiceGeneratorService,
             idempotencyService, paymentTransactionRepository, null);
    }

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
            PaymentTransactionRepository paymentTransactionRepository,
            PlatformTransactionManager transactionManager) {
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
        this.paymentTransactionRepository = paymentTransactionRepository;
        this.transactionManager = transactionManager;
    }

    /**
     * Executes the checkout conversion workflow converting active cart items into a confirmed order.
     * <p>
     * Enforces transactional integrity: rolls back all operations if inventory deduction fails.
     * Checks idempotency key to prevent duplicate order generation and safely resolves concurrent
     * same-key retries. Splits products across vendors into discrete {@link SubOrder} packages.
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
        for (int attempt = 0; attempt < 5; attempt++) {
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

        // Asynchronously generate invoice receipt in background worker thread
        if (asyncInvoiceGeneratorService != null) {
            asyncInvoiceGeneratorService.registerOrderSnapshot(savedOrder);
            asyncInvoiceGeneratorService.generateOrderInvoiceAsync(savedOrder.getId());
        }

        OrderDto orderDto = toDto(savedOrder);
        if (req.getIdempotencyKey() != null && !req.getIdempotencyKey().isBlank() && idempotencyService != null) {
            idempotencyService.recordOrder(userId, req.getIdempotencyKey(), orderDto);
        }

        return orderDto;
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
        // Deterministically sort cart items by product ID in ascending order to prevent deadlocks
        // when concurrent checkout transactions touch overlapping sets of products.
        List<CartItem> sortedItems = new ArrayList<>(cartItems);
        sortedItems.sort(Comparator.comparing(item -> item.getProduct().getId()));
        for (CartItem cartItem : sortedItems) {
            inventoryService.deductStock(cartItem.getProduct().getId(), cartItem.getQuantity());
            flashDealService.recordPurchase(cartItem.getProduct().getId(), cartItem.getQuantity());
        }
    }

    public static class OrderPricing {
        public final BigDecimal originalTotal;
        public final BigDecimal discountTotal;
        public final BigDecimal deliveryFee;
        public final BigDecimal taxAmount;
        public final BigDecimal finalTotal;

        OrderPricing(BigDecimal originalTotal, BigDecimal discountTotal, BigDecimal deliveryFee,
                     BigDecimal taxAmount, BigDecimal finalTotal) {
            this.originalTotal = originalTotal;
            this.discountTotal = discountTotal;
            this.deliveryFee = deliveryFee;
            this.taxAmount = taxAmount;
            this.finalTotal = finalTotal;
        }
    }

    public OrderPricing calculateOrderPricing(List<CartItem> cartItems) {
        if (cartItems == null || cartItems.isEmpty()) {
            BigDecimal zero = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
            return new OrderPricing(BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, zero, BigDecimal.ZERO);
        }

        BigDecimal originalTotal = BigDecimal.ZERO;
        BigDecimal finalSubtotal = BigDecimal.ZERO;

        for (CartItem item : cartItems) {
            Product p = item.getProduct();
            BigDecimal origPrice = (p.getOriginalPrice() != null) ? p.getOriginalPrice() : p.getPrice();
            originalTotal = originalTotal.add(origPrice.multiply(BigDecimal.valueOf(item.getQuantity())));
            finalSubtotal = finalSubtotal.add(p.getPrice().multiply(BigDecimal.valueOf(item.getQuantity())));
        }

        BigDecimal discountTotal = originalTotal.subtract(finalSubtotal);
        if (discountTotal.compareTo(BigDecimal.ZERO) < 0) {
            discountTotal = BigDecimal.ZERO;
        }

        BigDecimal deliveryFee = BigDecimal.ZERO;
        if (finalSubtotal.compareTo(BigDecimal.ZERO) > 0 && finalSubtotal.compareTo(BigDecimal.valueOf(500)) < 0) {
            deliveryFee = BigDecimal.valueOf(40);
        }

        BigDecimal effectiveRate = (taxRate != null && taxRate.compareTo(BigDecimal.ZERO) > 0)
                ? taxRate
                : BigDecimal.ZERO;
        BigDecimal taxAmount;
        BigDecimal finalTotal;
        if (effectiveRate.compareTo(BigDecimal.ZERO) == 0) {
            taxAmount = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
            finalTotal = finalSubtotal.add(deliveryFee);
        } else if (taxInclusive) {
            BigDecimal divisor = BigDecimal.ONE.add(effectiveRate);
            taxAmount = finalSubtotal.multiply(effectiveRate).divide(divisor, 2, RoundingMode.HALF_UP);
            finalTotal = finalSubtotal.add(deliveryFee);
        } else {
            taxAmount = finalSubtotal.multiply(effectiveRate).setScale(2, RoundingMode.HALF_UP);
            finalTotal = finalSubtotal.add(deliveryFee).add(taxAmount);
        }

        return new OrderPricing(originalTotal, discountTotal, deliveryFee, taxAmount, finalTotal);
    }

    private Order buildAndSaveOrder(User buyer, Address address, CreateOrderRequest req, OrderPricing pricing) {
        String orderNumber = "OD" + System.currentTimeMillis() + (int)(Math.random() * 900 + 100);
        String trackingNumber = "SK" + (100000000L + (long)(Math.random() * 900000000L));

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
                seller = buyer; // fallback safe
            }

            BigDecimal sSubtotal = sItems.stream()
                    .map(OrderItem::getSubtotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);

            String subOrderNum = savedOrder.getOrderNumber() + "-PKG" + pkgIndex;
            String pkgTrackingNum = "PKG" + (10000000L + (long)(Math.random() * 90000000L));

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
                "Your order " + savedOrder.getOrderNumber() + " with " + subOrders.size() + " package(s) has been successfully placed on ShopKart."
        );
        orderTrackingRepository.save(tracking);

        notificationService.notifyUser(
                buyer,
                "Order Placed Successfully",
                "Your order " + savedOrder.getOrderNumber() + " for â‚¹" + savedOrder.getFinalAmount() + " has been placed.",
                "ORDER"
        );
        auditService.log("ORDER_PLACED", buyer.getEmail(),
                "Placed order " + savedOrder.getOrderNumber() + " total â‚¹" + savedOrder.getFinalAmount(),
                "ORDER", savedOrder.getId());
    }

    /**
     * Retrieves all orders placed by the specified user.
     *
     * @param userId buyer user primary key ID
     * @return list of {@link OrderDto}
     */
    public List<OrderDto> getOrdersByUser(Long userId) {
        return orderRepository.findByBuyerIdOrderByCreatedAtDesc(userId).stream()
                .map(this::toDto)
                .collect(Collectors.toList());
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

        throw new BadRequestException("Unauthorized access to this order");
    }

    public OrderDto getOrderById(Long orderId, Long userId, boolean hasPrivileges) {
        return getOrderById(orderId, userId, hasPrivileges, false);
    }

    /**
     * Retrieves all orders containing products owned by the specified seller.
     *
     * @param sellerId seller user ID
     * @return distinct list of {@link OrderDto}
     */
    public List<OrderDto> getOrdersBySeller(Long sellerId) {
        return orderRepository.findOrdersBySellerId(sellerId).stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }

    /**
     * Retrieves vendor sub-orders assigned to the specified seller.
     *
     * @param sellerId seller user ID
     * @return list of {@link SubOrderDto}
     */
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

        throw new BadRequestException("Unauthorized access to sub-orders");
    }

    public List<SubOrderDto> getSubOrdersByOrderId(Long orderId, Long userId, boolean hasPrivileges) {
        return getSubOrdersByOrderId(orderId, userId, hasPrivileges, false);
    }

    /**
     * Retrieves all platform orders with pagination.
     *
     * @param pageable pagination parameters
     * @return paged {@link OrderDto}
     */
    public Page<OrderDto> getAllOrders(Pageable pageable) {
        return orderRepository.findAllByOrderByCreatedAtDesc(pageable).map(this::toDto);
    }

    /**
     * Updates overall order status according to strict finite state machine progression:
     * PLACED -> CONFIRMED -> SHIPPED -> OUT_FOR_DELIVERY -> DELIVERED, or CANCELLED.
     * Enforces ownership (BOLA prevention), restores inventory upon cancellation, and logs audit milestones.
     *
     * @param orderId order primary key ID
     * @param newStatus target {@link OrderStatus}
     * @param note optional cancellation or tracking note
     * @param updaterEmail email of the authenticated user performing the status update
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
                        item.getProduct() != null && item.getProduct().getSeller() != null &&
                        item.getProduct().getSeller().getId().equals(updater.getId())
                );
                if (!ownsItem) {
                    throw new BadRequestException("Seller does not own any products in this order");
                }
            } else {
                throw new BadRequestException("Unauthorized to update order status");
            }
        }

        OrderStatus currentStatus = order.getOrderStatus();
        if (currentStatus == OrderStatus.DELIVERED) {
            throw new BadRequestException("Order is already DELIVERED and cannot change status");
        }
        if (currentStatus == OrderStatus.CANCELLED) {
            throw new BadRequestException("Order is CANCELLED and cannot change status");
        }

        if (newStatus == OrderStatus.PLACED) {
            throw new BadRequestException("Cannot rewind order status back to PLACED");
        }

        if (newStatus == OrderStatus.CANCELLED) {
            if (currentStatus == OrderStatus.SHIPPED || currentStatus == OrderStatus.OUT_FOR_DELIVERY) {
                throw new BadRequestException("Order cannot be cancelled once shipped or out for delivery");
            }
        }

        // Validate state machine progression
        if (newStatus == OrderStatus.CONFIRMED && currentStatus != OrderStatus.PLACED) {
            throw new BadRequestException("Only PLACED orders can be CONFIRMED");
        }
        if (newStatus == OrderStatus.SHIPPED && currentStatus != OrderStatus.CONFIRMED) {
            throw new BadRequestException("Order must be CONFIRMED before shipping");
        }
        if (newStatus == OrderStatus.OUT_FOR_DELIVERY && currentStatus != OrderStatus.SHIPPED) {
            throw new BadRequestException("Order must be SHIPPED before out for delivery");
        }
        if (newStatus == OrderStatus.DELIVERED && currentStatus != OrderStatus.OUT_FOR_DELIVERY) {
            throw new BadRequestException("Order must be OUT_FOR_DELIVERY before delivered");
        }

        if (newStatus == OrderStatus.CANCELLED) {
            // Restore inventory
            for (OrderItem item : order.getItems()) {
                if (item.getProduct() != null) {
                    inventoryService.restoreStock(item.getProduct().getId(), item.getQuantity());
                }
            }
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

        // Synchronize matching sub-orders
        for (SubOrder so : subOrders) {
            if (updater.getRole() == Role.ADMIN || (so.getSeller() != null && so.getSeller().getId().equals(updater.getId()))) {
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

        // Add tracking milestone
        String title = formatStatusTitle(newStatus);
        String desc = (note != null && !note.isBlank()) ? note : "Order status updated to " + title;
        OrderTracking tracking = new OrderTracking(saved, newStatus, title, desc);
        orderTrackingRepository.save(tracking);

        notificationService.notifyUser(
                order.getBuyer(),
                "Order Update: " + title,
                "Your order " + order.getOrderNumber() + " is now " + title + ".",
                "ORDER"
        );
        auditService.log("ORDER_STATUS_CHANGED", updaterEmail,
                "Changed order " + order.getOrderNumber() + " from " + currentStatus + " to " + newStatus,
                "ORDER", saved.getId());

        return toDto(saved);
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
            throw new BadRequestException("You do not have permission to manage this package");
        }

        OrderStatus currentStatus = subOrder.getStatus();
        if (currentStatus == OrderStatus.DELIVERED) {
            throw new BadRequestException("Package is already DELIVERED and cannot change status");
        }
        if (currentStatus == OrderStatus.CANCELLED) {
            throw new BadRequestException("Package is CANCELLED and cannot change status");
        }

        if (newStatus == OrderStatus.PLACED) {
            throw new BadRequestException("Cannot rewind package status to PLACED");
        }

        if (newStatus == OrderStatus.CANCELLED) {
            if (currentStatus == OrderStatus.SHIPPED || currentStatus == OrderStatus.OUT_FOR_DELIVERY) {
                throw new BadRequestException("Package cannot be cancelled once shipped or out for delivery");
            }
            // Restore inventory for package items
            if (subOrder.getItems() != null) {
                for (OrderItem item : subOrder.getItems()) {
                    if (item.getProduct() != null) {
                        inventoryService.restoreStock(item.getProduct().getId(), item.getQuantity());
                    }
                }
            }
            subOrder.setCancellationReason(note != null && !note.isBlank() ? note : "Cancelled by seller/admin");
        }

        // Validate state transitions
        if (newStatus == OrderStatus.CONFIRMED && currentStatus != OrderStatus.PLACED) {
            throw new BadRequestException("Only PLACED packages can be CONFIRMED");
        }
        if (newStatus == OrderStatus.SHIPPED && currentStatus != OrderStatus.CONFIRMED) {
            throw new BadRequestException("Package must be CONFIRMED before shipping");
        }
        if (newStatus == OrderStatus.OUT_FOR_DELIVERY && currentStatus != OrderStatus.SHIPPED) {
            throw new BadRequestException("Package must be SHIPPED before out for delivery");
        }
        if (newStatus == OrderStatus.DELIVERED && currentStatus != OrderStatus.OUT_FOR_DELIVERY) {
            throw new BadRequestException("Package must be OUT_FOR_DELIVERY before delivered");
        }

        subOrder.setStatus(newStatus);
        subOrder.setUpdatedAt(LocalDateTime.now());
        SubOrder savedSubOrder = subOrderRepository.save(subOrder);

        // Update tracking on master order
        Order order = subOrder.getOrder();
        String sellerName = (subOrder.getSeller() != null && subOrder.getSeller().getStoreName() != null)
                ? subOrder.getSeller().getStoreName()
                : (subOrder.getSeller() != null ? subOrder.getSeller().getName() : "Seller");
        String trackingTitle = "Package " + subOrder.getSubOrderNumber() + " " + formatStatusTitle(newStatus);
        String trackingDesc = (note != null && !note.isBlank())
                ? note
                : "Package from " + sellerName + " is now " + formatStatusTitle(newStatus);

        OrderTracking tracking = new OrderTracking(order, newStatus, trackingTitle, trackingDesc);
        orderTrackingRepository.save(tracking);

        // Recalculate Master Order Status based on all vendor packages
        List<SubOrder> allPackages = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(order.getId());
        List<SubOrder> activePackages = allPackages.stream()
                .filter(p -> p.getStatus() != OrderStatus.CANCELLED)
                .collect(Collectors.toList());

        if (activePackages.isEmpty()) {
            // All packages have been cancelled
            order.setOrderStatus(OrderStatus.CANCELLED);
            order.setCancellationReason("All packages in this order were cancelled");
            if (order.getPaymentStatus() == PaymentStatus.PAID) {
                order.setPaymentStatus(PaymentStatus.REFUNDED);
            }
        } else {
            boolean allDelivered = activePackages.stream().allMatch(p -> p.getStatus() == OrderStatus.DELIVERED);
            boolean allOutOrDelivered = activePackages.stream().allMatch(p -> p.getStatus() == OrderStatus.OUT_FOR_DELIVERY || p.getStatus() == OrderStatus.DELIVERED);
            boolean anyShippedOrOut = activePackages.stream().anyMatch(p -> p.getStatus() == OrderStatus.SHIPPED || p.getStatus() == OrderStatus.OUT_FOR_DELIVERY || p.getStatus() == OrderStatus.DELIVERED);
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
        order.setUpdatedAt(LocalDateTime.now());
        orderRepository.save(order);

        auditService.log("PACKAGE_STATUS_UPDATED", updaterEmail,
                "Updated package " + subOrder.getSubOrderNumber() + " to " + newStatus,
                "SUB_ORDER", savedSubOrder.getId());

        return toSubOrderDto(savedSubOrder);
    }

    /**
     * Cancels an order, restocks inventory, updates payment status to REFUNDED if paid,
     * and logs tracking and audit records.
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
            throw new BadRequestException("Unauthorized to cancel this order");
        }

        if (order.getOrderStatus() == OrderStatus.SHIPPED ||
            order.getOrderStatus() == OrderStatus.OUT_FOR_DELIVERY ||
            order.getOrderStatus() == OrderStatus.DELIVERED) {
            throw new BadRequestException("Order cannot be cancelled once shipped. You may initiate a return after delivery.");
        }

        if (order.getOrderStatus() == OrderStatus.CANCELLED) {
            throw new BadRequestException("Order is already cancelled");
        }

        // Restore inventory
        for (OrderItem item : order.getItems()) {
            if (item.getProduct() != null) {
                inventoryService.restoreStock(item.getProduct().getId(), item.getQuantity());
            }
        }

        if (order.getPaymentStatus() == PaymentStatus.PAID) {
            order.setPaymentStatus(PaymentStatus.REFUNDED);
        }
        order.setOrderStatus(OrderStatus.CANCELLED);
        order.setCancellationReason(reason != null ? reason : "Cancelled by customer");
        order.setUpdatedAt(LocalDateTime.now());
        Order saved = orderRepository.save(order);

        // Cancel all sub-orders
        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(orderId);
        for (SubOrder so : subOrders) {
            so.setStatus(OrderStatus.CANCELLED);
            so.setCancellationReason(reason != null ? reason : "Order cancelled by customer");
            so.setUpdatedAt(LocalDateTime.now());
        }
        subOrderRepository.saveAll(subOrders);

        OrderTracking tracking = new OrderTracking(
                saved,
                OrderStatus.CANCELLED,
                "Order Cancelled",
                order.getCancellationReason()
        );
        orderTrackingRepository.save(tracking);

        notificationService.notifyUser(
                order.getBuyer(),
                "Order Cancelled",
                "Your order " + order.getOrderNumber() + " has been cancelled.",
                "ORDER"
        );
        auditService.log("ORDER_CANCELLED", order.getBuyer().getEmail(),
                "Cancelled order " + order.getOrderNumber() + ". Reason: " + order.getCancellationReason(),
                "ORDER", saved.getId());

        return toDto(saved);
    }

    private String formatStatusTitle(OrderStatus status) {
        switch (status) {
            case PLACED: return "Order Placed";
            case CONFIRMED: return "Order Confirmed";
            case SHIPPED: return "Shipped";
            case OUT_FOR_DELIVERY: return "Out for Delivery";
            case DELIVERED: return "Delivered";
            case CANCELLED: return "Cancelled";
            default: return status.name();
        }
    }

    public SubOrderDto toSubOrderDto(SubOrder s) {
        SubOrderDto dto = new SubOrderDto();
        dto.setId(s.getId());
        dto.setSubOrderNumber(s.getSubOrderNumber());
        dto.setOrderId(s.getOrder() != null ? s.getOrder().getId() : null);
        dto.setOrderNumber(s.getOrder() != null ? s.getOrder().getOrderNumber() : null);
        if (s.getSeller() != null) {
            dto.setSellerId(s.getSeller().getId());
            dto.setSellerName(s.getSeller().getName());
            dto.setStoreName(s.getSeller().getStoreName() != null ? s.getSeller().getStoreName() : s.getSeller().getName());
        }
        dto.setStatus(s.getStatus());
        dto.setSubtotal(s.getSubtotal());
        dto.setShippingFee(s.getShippingFee());
        dto.setTrackingNumber(s.getTrackingNumber());
        dto.setCarrier(s.getCarrier());
        dto.setCancellationReason(s.getCancellationReason());
        dto.setCreatedAt(s.getCreatedAt());
        dto.setUpdatedAt(s.getUpdatedAt());

        if (s.getItems() != null) {
            dto.setItems(s.getItems().stream().map(this::toOrderItemDto).collect(Collectors.toList()));
        }
        return dto;
    }

    public OrderItemDto toOrderItemDto(OrderItem i) {
        OrderItemDto itemDto = new OrderItemDto(
                i.getId(),
                i.getProduct() != null ? i.getProduct().getId() : null,
                i.getProductName(),
                i.getProductImageUrl(),
                i.getPrice(),
                i.getQuantity(),
                i.getSubtotal()
        );
        if (i.getProduct() != null && i.getProduct().getSeller() != null) {
            itemDto.setSellerId(i.getProduct().getSeller().getId());
            itemDto.setSellerName(i.getProduct().getSeller().getStoreName() != null
                    ? i.getProduct().getSeller().getStoreName()
                    : i.getProduct().getSeller().getName());
        }
        return itemDto;
    }

    public OrderDto toDto(Order o) {
        OrderDto dto = new OrderDto();
        dto.setId(o.getId());
        dto.setOrderNumber(o.getOrderNumber());
        if (o.getBuyer() != null) {
            dto.setBuyerId(o.getBuyer().getId());
            dto.setBuyerName(o.getBuyer().getName());
            dto.setBuyerEmail(o.getBuyer().getEmail());
        }
        dto.setTotalAmount(o.getTotalAmount());
        dto.setDiscountAmount(o.getDiscountAmount());
        dto.setDeliveryFee(o.getDeliveryFee());
        dto.setTaxAmount(o.getTaxAmount());
        dto.setFinalAmount(o.getFinalAmount());
        dto.setPaymentMethod(o.getPaymentMethod());
        dto.setPaymentStatus(o.getPaymentStatus());
        dto.setPaymentTransactionId(o.getPaymentTransactionId());
        dto.setOrderStatus(o.getOrderStatus());
        dto.setShippingAddressSnapshot(o.getShippingAddressSnapshot());
        dto.setTrackingNumber(o.getTrackingNumber());
        dto.setCancellationReason(o.getCancellationReason());
        dto.setCreatedAt(o.getCreatedAt());

        if (o.getItems() != null) {
            dto.setItems(o.getItems().stream().map(this::toOrderItemDto).collect(Collectors.toList()));
        }

        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(o.getId());
        dto.setSubOrders(subOrders.stream().map(this::toSubOrderDto).collect(Collectors.toList()));

        List<OrderTracking> trackings = orderTrackingRepository.findByOrderIdOrderByTimestampAsc(o.getId());
        dto.setTrackingEvents(trackings.stream().map(t -> new OrderTrackingDto(
                t.getId(),
                t.getStatus(),
                t.getTitle(),
                t.getDescription(),
                t.getTimestamp()
        )).collect(Collectors.toList()));

        return dto;
    }

    /**
     * Cancels unpaid non-COD orders that have remained in {@code PLACED} status past the configured
     * pending payment timeout (default 15 minutes), restoring product inventory and updating sub-orders.
     * Each order is locked and processed independently to avoid racing with concurrent payment completion.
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

        if (order.getItems() != null) {
            for (OrderItem item : order.getItems()) {
                if (item.getProduct() != null) {
                    inventoryService.restoreStock(item.getProduct().getId(), item.getQuantity());
                }
            }
        }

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
}
