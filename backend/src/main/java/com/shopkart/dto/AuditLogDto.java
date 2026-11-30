package com.shopkart.dto;

import com.shopkart.entity.AuditLog;
import java.time.LocalDateTime;

/**
 * Data transfer object representing a platform audit log entry.
 */
public class AuditLogDto {

    private Long id;
    private String action;
    private String performedBy;
    private String details;
    private String entityType;
    private Long entityId;
    private LocalDateTime timestamp;

    public AuditLogDto() {
    }

    public AuditLogDto(Long id, String action, String performedBy, String details, String entityType, Long entityId, LocalDateTime timestamp) {
        this.id = id;
        this.action = action;
        this.performedBy = performedBy;
        this.details = details;
        this.entityType = entityType;
        this.entityId = entityId;
        this.timestamp = timestamp;
    }

    public static AuditLogDto fromEntity(AuditLog log) {
        if (log == null) {
            return null;
        }
        return new AuditLogDto(
                log.getId(),
                log.getAction(),
                log.getPerformedBy(),
                log.getDetails(),
                log.getEntityType(),
                log.getEntityId(),
                log.getTimestamp()
        );
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getAction() {
        return action;
    }

    public void setAction(String action) {
        this.action = action;
    }

    public String getPerformedBy() {
        return performedBy;
    }

    public void setPerformedBy(String performedBy) {
        this.performedBy = performedBy;
    }

    public String getDetails() {
        return details;
    }

    public void setDetails(String details) {
        this.details = details;
    }

    public String getEntityType() {
        return entityType;
    }

    public void setEntityType(String entityType) {
        this.entityType = entityType;
    }

    public Long getEntityId() {
        return entityId;
    }

    public void setEntityId(Long entityId) {
        this.entityId = entityId;
    }

    public LocalDateTime getTimestamp() {
        return timestamp;
    }

    public void setTimestamp(LocalDateTime timestamp) {
        this.timestamp = timestamp;
    }
}
