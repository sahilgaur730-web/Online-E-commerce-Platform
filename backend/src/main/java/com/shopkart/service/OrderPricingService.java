package com.shopkart.service;

import com.shopkart.config.properties.ShopkartProperties;
import com.shopkart.entity.CartItem;
import com.shopkart.entity.Product;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;

/**
 * Domain service responsible for computing checkout pricing totals, promotional discounts,
 * delivery fee rules (free at or above INR 500, otherwise INR 40), and inclusive/exclusive GST calculations.
 */
@Service
public class OrderPricingService {

    @Value("${shopkart.pricing.tax-rate:0.18}")
    private BigDecimal taxRate = new BigDecimal("0.18");

    @Value("${shopkart.pricing.tax-inclusive:true}")
    private boolean taxInclusive = true;

    @Autowired(required = false)
    public void setShopkartProperties(ShopkartProperties shopkartProperties) {
        if (shopkartProperties != null && shopkartProperties.getPricing() != null) {
            this.taxRate = BigDecimal.valueOf(shopkartProperties.getPricing().getTaxRate());
            this.taxInclusive = shopkartProperties.getPricing().isTaxInclusive();
        }
    }

    /**
     * Calculates line-item totals, discount savings, delivery fee, GST tax breakdown, and final payable amount.
     *
     * @param cartItems active cart items to price
     * @return computed {@link OrderService.OrderPricing} breakdown
     */
    public OrderService.OrderPricing calculateOrderPricing(List<CartItem> cartItems) {
        if (cartItems == null || cartItems.isEmpty()) {
            BigDecimal zero = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
            return new OrderService.OrderPricing(BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, zero, BigDecimal.ZERO);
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

        // Standard delivery fee rule: free at or above INR 500, otherwise INR 40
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
            // Extract inclusive GST portion: subtotal * r / (1 + r)
            BigDecimal divisor = BigDecimal.ONE.add(effectiveRate);
            taxAmount = finalSubtotal.multiply(effectiveRate).divide(divisor, 2, RoundingMode.HALF_UP);
            finalTotal = finalSubtotal.add(deliveryFee);
        } else {
            taxAmount = finalSubtotal.multiply(effectiveRate).setScale(2, RoundingMode.HALF_UP);
            finalTotal = finalSubtotal.add(deliveryFee).add(taxAmount);
        }

        return new OrderService.OrderPricing(originalTotal, discountTotal, deliveryFee, taxAmount, finalTotal);
    }
}
