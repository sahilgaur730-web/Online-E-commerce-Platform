package com.shopkart.repository;

import com.shopkart.entity.IdempotencyRecord;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface IdempotencyRecordRepository extends JpaRepository<IdempotencyRecord, Long> {

    Optional<IdempotencyRecord> findByUserIdAndIdempotencyKey(Long userId, String idempotencyKey);

    Optional<IdempotencyRecord> findByUserIdAndIdempotencyKeyAndOperationType(
            Long userId, String idempotencyKey, String operationType);
}
