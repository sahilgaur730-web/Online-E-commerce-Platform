package com.shopkart.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.PaymentResponse;
import com.shopkart.entity.IdempotencyRecord;
import com.shopkart.exception.BadRequestException;
import com.shopkart.repository.IdempotencyRecordRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;

/**
 * DB-backed idempotency service for checkout and payment verification operations.
 * Scopes every idempotency key uniquely to {@code (user_id, idempotency_key)} in PostgreSQL/H2.
 */
@Service
public class IdempotencyService {

    private static final Logger log = LoggerFactory.getLogger(IdempotencyService.class);
    private static final String OP_ORDER = "ORDER";
    private static final String OP_PAYMENT = "PAYMENT";

    private final IdempotencyRecordRepository idempotencyRecordRepository;
    private final ObjectMapper objectMapper;

    public IdempotencyService(
            IdempotencyRecordRepository idempotencyRecordRepository,
            ObjectMapper objectMapper) {
        this.idempotencyRecordRepository = idempotencyRecordRepository;
        this.objectMapper = objectMapper;
    }

    /**
     * Checks if an order was already processed for the given user and idempotency key.
     *
     * @param userId         Authenticated user ID
     * @param idempotencyKey Idempotency key from header or payload
     * @return Persisted OrderDto if present, else empty
     */
    @Transactional(readOnly = true)
    public Optional<OrderDto> getExistingOrder(Long userId, String idempotencyKey) {
        if (userId == null || idempotencyKey == null || idempotencyKey.isBlank()) {
            return Optional.empty();
        }
        String cleanKey = idempotencyKey.trim();
        Optional<IdempotencyRecord> recordOpt =
                idempotencyRecordRepository.findByUserIdAndIdempotencyKey(userId, cleanKey);
        if (recordOpt.isEmpty()) {
            return Optional.empty();
        }
        IdempotencyRecord record = recordOpt.get();
        if (!OP_ORDER.equals(record.getOperationType())) {
            throw new BadRequestException("Idempotency key already used for a different operation");
        }
        try {
            return Optional.of(objectMapper.readValue(record.getResponsePayload(), OrderDto.class));
        } catch (JsonProcessingException ex) {
            log.error("Failed to deserialize idempotent order payload for user={} key={}", userId, cleanKey, ex);
            throw new IllegalStateException("Corrupted idempotency record", ex);
        }
    }

    /**
     * Persists a completed order against the user-scoped idempotency key in the database.
     *
     * @param userId         Authenticated user ID
     * @param idempotencyKey Idempotency key
     * @param orderDto       Order DTO
     */
    @Transactional
    public void recordOrder(Long userId, String idempotencyKey, OrderDto orderDto) {
        if (userId == null || idempotencyKey == null || idempotencyKey.isBlank() || orderDto == null) {
            return;
        }
        String cleanKey = idempotencyKey.trim();
        if (idempotencyRecordRepository.findByUserIdAndIdempotencyKey(userId, cleanKey).isPresent()) {
            return;
        }
        try {
            String payload = objectMapper.writeValueAsString(orderDto);
            idempotencyRecordRepository.saveAndFlush(
                    new IdempotencyRecord(userId, cleanKey, OP_ORDER, payload)
            );
            log.info("Persisted DB idempotency record for user={} key={} order={}",
                    userId, cleanKey, orderDto.getOrderNumber());
        } catch (JsonProcessingException ex) {
            log.error("Failed to serialize order DTO for idempotency record user={} key={}", userId, cleanKey, ex);
            throw new IllegalStateException("Failed to persist idempotency record", ex);
        }
    }

    /**
     * Checks if a payment was already verified for the given user and idempotency key.
     *
     * @param userId         Authenticated user ID
     * @param idempotencyKey Idempotency key
     * @return Persisted PaymentResponse if present, else empty
     */
    @Transactional(readOnly = true)
    public Optional<PaymentResponse> getExistingPayment(Long userId, String idempotencyKey) {
        if (userId == null || idempotencyKey == null || idempotencyKey.isBlank()) {
            return Optional.empty();
        }
        String cleanKey = idempotencyKey.trim();
        Optional<IdempotencyRecord> recordOpt =
                idempotencyRecordRepository.findByUserIdAndIdempotencyKey(userId, cleanKey);
        if (recordOpt.isEmpty()) {
            return Optional.empty();
        }
        IdempotencyRecord record = recordOpt.get();
        if (!OP_PAYMENT.equals(record.getOperationType())) {
            throw new BadRequestException("Idempotency key already used for a different operation");
        }
        try {
            return Optional.of(objectMapper.readValue(record.getResponsePayload(), PaymentResponse.class));
        } catch (JsonProcessingException ex) {
            log.error("Failed to deserialize idempotent payment payload for user={} key={}", userId, cleanKey, ex);
            throw new IllegalStateException("Corrupted idempotency record", ex);
        }
    }

    /**
     * Persists a payment verification response against the user-scoped idempotency key in the database.
     *
     * @param userId          Authenticated user ID
     * @param idempotencyKey  Idempotency key
     * @param paymentResponse Payment response
     */
    @Transactional
    public void recordPayment(Long userId, String idempotencyKey, PaymentResponse paymentResponse) {
        if (userId == null || idempotencyKey == null || idempotencyKey.isBlank() || paymentResponse == null) {
            return;
        }
        String cleanKey = idempotencyKey.trim();
        if (idempotencyRecordRepository.findByUserIdAndIdempotencyKey(userId, cleanKey).isPresent()) {
            return;
        }
        try {
            String payload = objectMapper.writeValueAsString(paymentResponse);
            idempotencyRecordRepository.saveAndFlush(
                    new IdempotencyRecord(userId, cleanKey, OP_PAYMENT, payload)
            );
            log.info("Persisted DB idempotency record for user={} paymentKey={} txn={}",
                    userId, cleanKey, paymentResponse.getTransactionId());
        } catch (JsonProcessingException ex) {
            log.error("Failed to serialize payment response for idempotency record user={} key={}",
                    userId, cleanKey, ex);
            throw new IllegalStateException("Failed to persist idempotency record", ex);
        }
    }
}
