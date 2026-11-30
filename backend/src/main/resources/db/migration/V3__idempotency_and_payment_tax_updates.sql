-- Flyway Database Migration V3:
-- 1. Persistent DB-backed idempotency keys scoped uniquely by (user_id, idempotency_key)
-- 2. Gateway order ID column on payment_transactions for signature audit binding
-- 3. Tax amount column on orders for configurable GST breakdown

CREATE TABLE IF NOT EXISTS idempotency_keys (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    idempotency_key VARCHAR(255) NOT NULL,
    operation_type VARCHAR(50) NOT NULL,
    response_payload TEXT NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_idempotency_user_key UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_user_key ON idempotency_keys (user_id, idempotency_key);

ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS gateway_order_id VARCHAR(255);
CREATE INDEX IF NOT EXISTS idx_pt_gateway_order ON payment_transactions (gateway_order_id);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
