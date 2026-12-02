package com.shopkart.controller;

import com.shopkart.common.ApiResponse;
import com.shopkart.dto.PaymentIntentRequest;
import com.shopkart.dto.PaymentResponse;
import com.shopkart.dto.PaymentVerificationRequest;
import com.shopkart.security.UserPrincipal;
import com.shopkart.service.PaymentService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST controller for payment orchestration, intent generation, verification, and webhook ingestion.
 */
@RestController
@RequestMapping("/api/payments")
public class PaymentController {

    private final PaymentService paymentService;

    public PaymentController(PaymentService paymentService) {
        this.paymentService = paymentService;
    }

    /**
     * Initializes a payment intent and gateway order ID for an unfulfilled order.
     */
    @PostMapping("/create-intent")
    public ResponseEntity<ApiResponse<PaymentResponse>> createIntent(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody PaymentIntentRequest req) {
        PaymentResponse response = paymentService.createPaymentIntent(principal.getId(), req);
        return ResponseEntity.ok(ApiResponse.ok("Payment intent created", response));
    }

    /**
     * Verifies payment completion signature and transitions order to PAID.
     */
    @PostMapping("/verify")
    public ResponseEntity<ApiResponse<PaymentResponse>> verifyPayment(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKeyHeader,
            @RequestHeader(value = "X-Idempotency-Key", required = false) String xIdempotencyKeyHeader,
            @Valid @RequestBody PaymentVerificationRequest req) {
        String key = (idempotencyKeyHeader != null && !idempotencyKeyHeader.isBlank())
                ? idempotencyKeyHeader.trim()
                : (xIdempotencyKeyHeader != null && !xIdempotencyKeyHeader.isBlank())
                    ? xIdempotencyKeyHeader.trim()
                    : null;
        if (key != null && (req.getIdempotencyKey() == null || req.getIdempotencyKey().isBlank())) {
            req.setIdempotencyKey(key);
        }
        PaymentResponse response = paymentService.verifyPayment(principal.getId(), req);
        return ResponseEntity.ok(ApiResponse.ok("Payment processed", response));
    }

    /**
     * Ingests asynchronous webhook events dispatched by the payment gateway.
     * Verifies HMAC-SHA256 signature in {@code X-Razorpay-Signature} before parsing;
     * returns HTTP 401 Unauthorized on mismatch.
     */
    @PostMapping("/webhook")
    public ResponseEntity<ApiResponse<String>> handleWebhook(
            @RequestBody(required = false) String payload,
            @RequestHeader(value = "X-Razorpay-Signature", required = false) String signature) {
        boolean verified = paymentService.processWebhook(payload, signature);
        if (!verified) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(ApiResponse.error("Invalid or missing webhook signature"));
        }
        return ResponseEntity.ok(ApiResponse.ok("Webhook received and processed", "OK"));
    }
}
