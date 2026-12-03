-- ==============================================================================
-- Flyway Database Migration V5:
-- Add nullable latitude and longitude columns to addresses for live GPS / map pinning
-- Compatible with both H2 (PostgreSQL mode) and PostgreSQL 16
-- ==============================================================================

ALTER TABLE addresses ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

UPDATE addresses SET address_type = 'HOME' WHERE address_type IS NULL OR TRIM(address_type) = '';
