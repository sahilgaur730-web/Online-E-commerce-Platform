package com.shopkart.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * Strongly typed ShopKart pricing, tax, and order lifecycle configuration properties.
 */
@ConfigurationProperties(prefix = "shopkart")
@Validated
public class ShopkartProperties {

    private Pricing pricing = new Pricing();
    private Orders orders = new Orders();

    public static class Pricing {
        private double taxRate = 0.18;
        private boolean taxInclusive = true;

        public double getTaxRate() {
            return taxRate;
        }

        public void setTaxRate(double taxRate) {
            this.taxRate = taxRate;
        }

        public boolean isTaxInclusive() {
            return taxInclusive;
        }

        public void setTaxInclusive(boolean taxInclusive) {
            this.taxInclusive = taxInclusive;
        }
    }

    public static class Orders {
        private int pendingTimeoutMinutes = 15;
        private long cleanupIntervalMs = 60000;

        public int getPendingTimeoutMinutes() {
            return pendingTimeoutMinutes;
        }

        public void setPendingTimeoutMinutes(int pendingTimeoutMinutes) {
            this.pendingTimeoutMinutes = pendingTimeoutMinutes;
        }

        public long getCleanupIntervalMs() {
            return cleanupIntervalMs;
        }

        public void setCleanupIntervalMs(long cleanupIntervalMs) {
            this.cleanupIntervalMs = cleanupIntervalMs;
        }
    }

    public Pricing getPricing() {
        return pricing;
    }

    public void setPricing(Pricing pricing) {
        this.pricing = pricing;
    }

    public Orders getOrders() {
        return orders;
    }

    public void setOrders(Orders orders) {
        this.orders = orders;
    }
}
