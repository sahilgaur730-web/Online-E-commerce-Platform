package com.shopkart.service;

import com.shopkart.dto.AuditLogDto;
import com.shopkart.entity.AuditLog;
import com.shopkart.repository.AuditLogRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

/**
 * Service recording security and domain audit trails and exposing recent {@link AuditLogDto} entries.
 */
@Service
public class AuditService {

    private final AuditLogRepository auditLogRepository;

    public AuditService(AuditLogRepository auditLogRepository) {
        this.auditLogRepository = auditLogRepository;
    }

    /**
     * Persists a structured audit log entry for an administrative or business event.
     *
     * @param action action identifier (e.g. {@code ORDER_PLACED}, {@code USER_LOGIN})
     * @param performedBy actor email or {@code SYSTEM}
     * @param details human-readable event details
     * @param entityType affected entity type name
     * @param entityId affected entity primary key ID
     */
    @Transactional
    public void log(String action, String performedBy, String details, String entityType, Long entityId) {
        AuditLog auditLog = new AuditLog(action, performedBy, details, entityType, entityId);
        auditLogRepository.save(auditLog);
    }

    /**
     * Retrieves the 50 most recent audit log entries mapped to {@link AuditLogDto}.
     *
     * @return list of recent {@link AuditLogDto} entries ordered newest first
     */
    @Transactional(readOnly = true)
    public List<AuditLogDto> getRecentLogs() {
        return auditLogRepository.findTop50ByOrderByTimestampDesc().stream()
                .map(AuditLogDto::fromEntity)
                .collect(Collectors.toList());
    }
}
