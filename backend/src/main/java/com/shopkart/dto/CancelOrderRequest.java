package com.shopkart.dto;

import jakarta.validation.constraints.Size;

/**
 * Typed request payload for order cancellation with optional customer or admin reason.
 */
public class CancelOrderRequest {

    @Size(max = 500, message = "Cancellation reason must not exceed 500 characters")
    private String reason;

    public CancelOrderRequest() {
    }

    public CancelOrderRequest(String reason) {
        this.reason = reason;
    }

    public String getReason() {
        return reason;
    }

    public void setReason(String reason) {
        this.reason = reason;
    }
}
