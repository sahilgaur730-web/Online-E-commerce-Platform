-- ==============================================================================
-- Flyway Database Migration V4:
-- 1. Product SKU column with unique constraint and backfill
-- 2. Optimistic locking versioning for flash_deals
-- 3. Audit updated_at for users
-- 4. Unique (user_id, product_id) constraint on cart_items
-- 5. Webhook event deduplication ledger table
-- 6. Missing relational foreign key and lookup performance indexes
-- 7. Table CHECK constraints for domain and financial data integrity
-- Compatible with both H2 (PostgreSQL mode) and PostgreSQL 16
-- ==============================================================================

-- 1. Product SKU Column and Index
ALTER TABLE products ADD COLUMN IF NOT EXISTS sku VARCHAR(64);
UPDATE products SET sku = 'SKU-' || CAST(id AS VARCHAR(32)) WHERE sku IS NULL;
ALTER TABLE products ALTER COLUMN sku SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_products_sku ON products (sku);

-- 2. Optimistic Locking and Versioning
ALTER TABLE flash_deals ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 0;

-- 3. User Audit Timestamp
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- 4. Idempotency Key Expiry and Cart Constraints
ALTER TABLE idempotency_keys ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX IF NOT EXISTS uk_cart_user_product ON cart_items (user_id, product_id);

-- 5. Webhook Events Ledger for Deduplication
CREATE TABLE IF NOT EXISTS webhook_events (
    id BIGSERIAL PRIMARY KEY,
    event_id VARCHAR(255) NOT NULL,
    event_type VARCHAR(100),
    payload TEXT,
    created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_webhook_events_event_id UNIQUE (event_id)
);
CREATE INDEX IF NOT EXISTS idx_webhook_events_event_id ON webhook_events (event_id);

-- 6. Missing Relational Foreign Key & Query Performance Indexes
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses (user_id);
CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories (parent_id);
CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images (product_id);
CREATE INDEX IF NOT EXISTS idx_order_tracking_order ON order_tracking (order_id);
CREATE INDEX IF NOT EXISTS idx_order_tracking_sub_order ON order_tracking (sub_order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items (product_id);
CREATE INDEX IF NOT EXISTS idx_cart_items_product ON cart_items (product_id);
CREATE INDEX IF NOT EXISTS idx_wishlist_items_product ON wishlist_items (product_id);
CREATE INDEX IF NOT EXISTS idx_reviews_user ON reviews (user_id);
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);
CREATE INDEX IF NOT EXISTS idx_products_brand_featured_price ON products (brand, featured, price);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders (order_status, payment_status, created_at);
CREATE INDEX IF NOT EXISTS idx_sub_orders_status ON sub_orders (status);
CREATE INDEX IF NOT EXISTS idx_pt_status ON payment_transactions (status);

-- 7. Domain CHECK Constraints
ALTER TABLE products ADD CONSTRAINT chk_products_price CHECK (price >= 0);
ALTER TABLE products ADD CONSTRAINT chk_products_stock CHECK (stock >= 0);
ALTER TABLE cart_items ADD CONSTRAINT chk_cart_quantity CHECK (quantity > 0);
ALTER TABLE order_items ADD CONSTRAINT chk_order_items_quantity CHECK (quantity > 0);
ALTER TABLE orders ADD CONSTRAINT chk_orders_amount CHECK (final_amount >= 0);
