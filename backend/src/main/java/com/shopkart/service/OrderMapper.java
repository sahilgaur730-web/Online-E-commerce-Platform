package com.shopkart.service;

import com.shopkart.dto.OrderDto;
import com.shopkart.dto.OrderItemDto;
import com.shopkart.dto.OrderTrackingDto;
import com.shopkart.dto.SubOrderDto;
import com.shopkart.entity.Order;
import com.shopkart.entity.OrderItem;
import com.shopkart.entity.OrderTracking;
import com.shopkart.entity.SubOrder;
import com.shopkart.repository.OrderItemRepository;
import com.shopkart.repository.OrderTrackingRepository;
import com.shopkart.repository.SubOrderRepository;
import org.hibernate.Hibernate;
import org.springframework.data.domain.Page;
import org.springframework.stereotype.Component;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Component responsible for mapping {@link Order}, {@link SubOrder}, {@link OrderItem}, and {@link OrderTracking}
 * entities into REST DTOs while avoiding N+1 queries via batch repository lookups.
 */
@Component
public class OrderMapper {

    private final OrderItemRepository orderItemRepository;
    private final SubOrderRepository subOrderRepository;
    private final OrderTrackingRepository orderTrackingRepository;

    public OrderMapper(
            OrderItemRepository orderItemRepository,
            SubOrderRepository subOrderRepository,
            OrderTrackingRepository orderTrackingRepository) {
        this.orderItemRepository = orderItemRepository;
        this.subOrderRepository = subOrderRepository;
        this.orderTrackingRepository = orderTrackingRepository;
    }

    /**
     * Maps a list of {@link Order} entities into {@link OrderDto}s using O(1) batch queries
     * for items (when uninitialized), sub-orders, and tracking events instead of per-order queries.
     *
     * @param orders list of orders
     * @return mapped list of {@link OrderDto}
     */
    public List<OrderDto> toDtoList(List<Order> orders) {
        if (orders == null || orders.isEmpty()) {
            return Collections.emptyList();
        }
        List<Long> orderIds = orders.stream().map(Order::getId).toList();

        boolean needsBatchItems = orders.stream().anyMatch(o -> !Hibernate.isInitialized(o.getItems()));
        Map<Long, List<OrderItem>> itemsByOrderId = needsBatchItems
                ? orderItemRepository.findByOrderIdIn(orderIds).stream()
                        .collect(Collectors.groupingBy(item -> item.getOrder().getId()))
                : Collections.emptyMap();

        Map<Long, List<SubOrder>> subOrdersByOrderId = subOrderRepository
                .findByOrderIdInOrderByCreatedAtAsc(orderIds).stream()
                .collect(Collectors.groupingBy(so -> so.getOrder().getId()));

        Map<Long, List<OrderTracking>> trackingsByOrderId = orderTrackingRepository
                .findByOrderIdInOrderByTimestampAsc(orderIds).stream()
                .collect(Collectors.groupingBy(t -> t.getOrder().getId()));

        return orders.stream()
                .map(o -> mapOrder(
                        o,
                        Hibernate.isInitialized(o.getItems())
                                ? o.getItems()
                                : itemsByOrderId.getOrDefault(o.getId(), Collections.emptyList()),
                        subOrdersByOrderId.getOrDefault(o.getId(), Collections.emptyList()),
                        trackingsByOrderId.getOrDefault(o.getId(), Collections.emptyList())
                ))
                .collect(Collectors.toList());
    }

    /**
     * Maps a {@link Page} of {@link Order} entities into a {@link Page} of {@link OrderDto}
     * while preserving database-level pagination and eliminating N+1 queries.
     *
     * @param orderPage paged orders
     * @return paged {@link OrderDto}
     */
    public Page<OrderDto> toDtoPage(Page<Order> orderPage) {
        List<OrderDto> mapped = toDtoList(orderPage.getContent());
        Map<Long, OrderDto> dtoById = mapped.stream()
                .collect(Collectors.toMap(OrderDto::getId, d -> d));
        return orderPage.map(o -> dtoById.get(o.getId()));
    }

    /**
     * Maps a single {@link Order} entity into an {@link OrderDto}.
     *
     * @param o order entity
     * @return mapped {@link OrderDto}
     */
    public OrderDto toDto(Order o) {
        List<OrderItem> items = Hibernate.isInitialized(o.getItems())
                ? o.getItems()
                : orderItemRepository.findByOrderId(o.getId());
        List<SubOrder> subOrders = subOrderRepository.findByOrderIdOrderByCreatedAtAsc(o.getId());
        List<OrderTracking> trackings = orderTrackingRepository.findByOrderIdOrderByTimestampAsc(o.getId());
        return mapOrder(o, items, subOrders, trackings);
    }

    /**
     * Maps a {@link SubOrder} entity into a {@link SubOrderDto}.
     *
     * @param s sub-order entity
     * @return mapped {@link SubOrderDto}
     */
    public SubOrderDto toSubOrderDto(SubOrder s) {
        SubOrderDto dto = new SubOrderDto();
        dto.setId(s.getId());
        dto.setSubOrderNumber(s.getSubOrderNumber());
        dto.setOrderId(s.getOrder() != null ? s.getOrder().getId() : null);
        dto.setOrderNumber(s.getOrder() != null ? s.getOrder().getOrderNumber() : null);
        if (s.getSeller() != null) {
            dto.setSellerId(s.getSeller().getId());
            dto.setSellerName(s.getSeller().getName());
            dto.setStoreName(s.getSeller().getStoreName() != null
                    ? s.getSeller().getStoreName()
                    : s.getSeller().getName());
        }
        dto.setStatus(s.getStatus());
        dto.setSubtotal(s.getSubtotal());
        dto.setShippingFee(s.getShippingFee());
        dto.setTrackingNumber(s.getTrackingNumber());
        dto.setCarrier(s.getCarrier());
        dto.setCancellationReason(s.getCancellationReason());
        dto.setCreatedAt(s.getCreatedAt());
        dto.setUpdatedAt(s.getUpdatedAt());

        if (s.getItems() != null && Hibernate.isInitialized(s.getItems())) {
            dto.setItems(s.getItems().stream().map(this::toOrderItemDto).collect(Collectors.toList()));
        }
        return dto;
    }

    /**
     * Maps an {@link OrderItem} entity into an {@link OrderItemDto}.
     *
     * @param i order item entity
     * @return mapped {@link OrderItemDto}
     */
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

    private OrderDto mapOrder(
            Order o,
            List<OrderItem> items,
            List<SubOrder> subOrders,
            List<OrderTracking> trackings) {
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

        if (items != null) {
            dto.setItems(items.stream().map(this::toOrderItemDto).collect(Collectors.toList()));
        }
        if (subOrders != null) {
            dto.setSubOrders(subOrders.stream().map(this::toSubOrderDto).collect(Collectors.toList()));
        }
        if (trackings != null) {
            dto.setTrackingEvents(trackings.stream().map(t -> new OrderTrackingDto(
                    t.getId(),
                    t.getStatus(),
                    t.getTitle(),
                    t.getDescription(),
                    t.getTimestamp()
            )).collect(Collectors.toList()));
        }

        return dto;
    }
}
