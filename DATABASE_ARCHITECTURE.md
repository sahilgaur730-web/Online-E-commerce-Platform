# ShopCart Database Architecture

**ShopCart** uses **PostgreSQL (Supabase)** with **Prisma ORM 7.10.1** (`@prisma/adapter-pg`), strict TypeScript services under `src/lib/db/`, integer-paise currency accounting, and defense-in-depth Row-Level Security (`supabase/rls_policies.sql`).

> **Workspace Coexistence Note:** This repository also contains pre-existing `backend/` (Spring Boot) and `frontend/` (Vite/React) directories from an earlier project. ShopCart's Next.js + Prisma + Supabase foundation lives cleanly at the workspace root (`prisma/`, `src/`, `supabase/`, `DATABASE_ARCHITECTURE.md`) without modifying `backend/` or `frontend/`.

---

## 1. Entity-Relationship Diagram (14 Models, 5 Enums)

```mermaid
erDiagram
    users ||--o{ addresses : "has"
    users ||--o| carts : "owns"
    users ||--o{ wishlist_items : "saves"
    users ||--o{ orders : "places"
    users ||--o{ reviews : "writes"

    categories ||--o{ categories : "parent_of"
    categories ||--o{ products : "contains"

    products ||--o{ product_images : "has"
    products ||--o{ product_variants : "has"
    products ||--o{ wishlist_items : "wishlisted_in"
    products ||--o{ reviews : "receives"

    product_variants ||--o{ cart_items : "added_to"
    product_variants ||--o{ order_items : "ordered_as"

    carts ||--o{ cart_items : "contains"

    coupons ||--o{ orders : "applied_to"

    orders ||--o{ order_items : "includes"
    orders ||--o{ payments : "settled_by"

    users {
        uuid id PK
        string email UK
        string name
        string phone
        user_role role
        datetime created_at
        datetime updated_at
    }

    addresses {
        uuid id PK
        uuid user_id FK
        string full_name
        string phone
        string line1
        string line2
        string city
        string state
        string postal_code
        string country
        boolean is_default
    }

    categories {
        uuid id PK
        string name
        string slug UK
        string description
        string image_url
        uuid parent_id FK
    }

    products {
        uuid id PK
        string name
        string slug UK
        string description
        uuid category_id FK
        string brand
        boolean is_featured
        boolean is_active
        datetime created_at
        datetime updated_at
    }

    product_images {
        uuid id PK
        uuid product_id FK
        string url
        string alt_text
        int sort_order
    }

    product_variants {
        uuid id PK
        uuid product_id FK
        string sku UK
        string size
        string color
        int price_in_paise
        int compare_at_price_in_paise
        int stock_quantity
        boolean is_active
    }

    carts {
        uuid id PK
        uuid user_id UK,FK
        string session_token UK
        datetime created_at
        datetime updated_at
    }

    cart_items {
        uuid id PK
        uuid cart_id FK
        uuid variant_id FK
        int quantity
    }

    wishlist_items {
        uuid id PK
        uuid user_id FK
        uuid product_id FK
        datetime created_at
    }

    coupons {
        uuid id PK
        string code UK
        discount_type discount_type
        int discount_value
        int min_order_in_paise
        int max_uses
        int used_count
        datetime expires_at
        boolean is_active
    }

    orders {
        uuid id PK
        string order_number UK
        uuid user_id FK
        jsonb address_snapshot
        int subtotal_in_paise
        int discount_in_paise
        int shipping_in_paise
        int total_in_paise
        uuid coupon_id FK
        order_status status
        datetime created_at
        datetime updated_at
    }

    order_items {
        uuid id PK
        uuid order_id FK
        uuid variant_id FK
        string product_name_snapshot
        string variant_label_snapshot
        int unit_price_in_paise
        int quantity
    }

    payments {
        uuid id PK
        uuid order_id FK
        payment_provider provider
        string provider_order_id
        string provider_payment_id
        int amount_in_paise
        payment_status status
        datetime created_at
    }

    reviews {
        uuid id PK
        uuid user_id FK
        uuid product_id FK
        int rating
        string comment
        boolean is_verified_purchase
        datetime created_at
    }
```

### Database Enums
- `user_role`: `CUSTOMER`, `ADMIN`
- `discount_type`: `PERCENTAGE`, `FIXED`
- `order_status`: `PENDING`, `CONFIRMED`, `PACKED`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `REFUNDED`
- `payment_provider`: `RAZORPAY`, `STRIPE`, `COD`
- `payment_status`: `PENDING`, `PAID`, `FAILED`, `REFUNDED`

---

## 2. Core Data Integrity & Accounting Rules

### 2.1 Integer Paise Money Rule (Zero `Float`)
- Every monetary column (`price_in_paise`, `compare_at_price_in_paise`, `min_order_in_paise`, `subtotal_in_paise`, `discount_in_paise`, `shipping_in_paise`, `total_in_paise`, `unit_price_in_paise`, `amount_in_paise`) is stored as an **integer (`Int` / `INTEGER`)** in paise (`₹499.00 = 49900`).
- Zero `Float` fields exist in `prisma/schema.prisma`.
- Percentage coupons truncate deterministically via `Math.floor((subtotalInPaise * discountValue) / 100)`, and `discountInPaise` is capped at `subtotalInPaise` so `totalInPaise = subtotalInPaise - discountInPaise + shippingInPaise` can never become negative.

### 2.2 Immutable Order Snapshot Pattern
- **`orders.address_snapshot` (`JSONB`)**: Stores the full shipping address at checkout time so future edits or deletions in `addresses` never mutate historical order records.
- **`order_items`**: Captures `product_name_snapshot`, `variant_label_snapshot`, and `unit_price_in_paise` at purchase time so catalog price changes or product renames do not alter past invoices.

### 2.3 Non-Negative Stock & Concurrency Architecture
Overselling, coupon exhaustion races, and deadlocks are prevented with layered guarantees:
1. **Database `CHECK` constraints (`supabase/rls_policies.sql`)**:
   - `product_variants`: `stock_quantity >= 0`, `price_in_paise >= 0`, `compare_at_price_in_paise IS NULL OR compare_at_price_in_paise >= price_in_paise`
   - `cart_items` & `order_items`: `quantity > 0`
   - `carts`: `user_id IS NOT NULL OR session_token IS NOT NULL`
   - `coupons`: `discount_value > 0`, `used_count >= 0`, `max_uses IS NULL OR (max_uses > 0 AND used_count <= max_uses)`
   - `reviews`: `rating >= 1 AND rating <= 5`
2. **Atomic Conditional `updateMany` inside `prisma.$transaction`**:
   - Checkout never performs a non-atomic read-then-write. It runs `tx.productVariant.updateMany({ where: { id, isActive: true, stockQuantity: { gte: qty } }, data: { stockQuantity: { decrement: qty } } })` and throws `InsufficientStockError` if `count === 0`, rolling back the entire transaction.
   - Coupon redemption similarly runs a conditional `updateMany` checking `isActive: true`, `expiresAt`, and `usedCount < maxUses`.
3. **AB-BA Deadlock Prevention**:
   - Both `checkoutOrder` (stock decrement) and `updateOrderStatus` (stock restoration on cancellation) sort line items by `variantId ASC` before acquiring row locks on `product_variants`.
4. **Order State Machine Guard**:
   - `updateOrderStatus` validates transitions against `ALLOWED_ORDER_TRANSITIONS` and performs `tx.order.updateMany({ where: { id, status: expectedPriorStatus }, data: { status: targetStatus } })` so concurrent cancellation requests cannot restore stock twice.

---

## 3. Supabase Connection Pooling vs. Direct Migrations

ShopCart separates runtime queries from DDL migrations in `.env.example`, `prisma.config.ts`, and `src/lib/prisma.ts`:

| Variable | Port | Usage | Notes |
|---|---|---|---|
| `DATABASE_URL` | `6543` (Supavisor Transaction Pooler) | Next.js runtime (`src/lib/prisma.ts`) via `@prisma/adapter-pg` | Append `?pgbouncer=true&connection_limit=1` for serverless / Edge-friendly pooling. |
| `DIRECT_URL` | `5432` (Direct PostgreSQL) | Prisma CLI (`prisma.config.ts`: `prisma migrate dev/deploy`, `prisma db seed`) | Required for DDL locks and advisory locks used by Prisma Migrate. |

`src/lib/prisma.ts` caches both the `pg.Pool` and `PrismaClient` instances on `globalThis` when `NODE_ENV !== "production"` to prevent connection exhaustion during Next.js hot module replacement (HMR).

---

## 4. Supabase Row-Level Security (`supabase/rls_policies.sql`)

- **RLS enabled on all 14 `public.*` tables**.
- **`private.is_admin()` (`SECURITY DEFINER`, `SET search_path = ''`)**: Lives in a non-exposed `private` schema, checks `(SELECT auth.uid())` against `public.users.role = 'ADMIN'`, revokes `EXECUTE` from `PUBLIC` and `anon`, and grants `USAGE`/`EXECUTE` strictly to `authenticated`.
- **Performance**: All UID predicates wrap `(SELECT auth.uid())` for per-statement `initPlan` caching, paired with explicit indexes on every `user_id` and foreign-key column.
- **Role-Escalation Guard**: `public.users` `UPDATE` `WITH CHECK` uses `private.is_customer_role_unchanged(id, role)` so non-admin users cannot promote themselves to `ADMIN`.
- **Guest Cart Protection**: Guest carts (`carts.user_id IS NULL`) are blocked from the Supabase Data API (`anon` and `authenticated`) and accessed exclusively server-side via Prisma (`src/lib/db/cart.ts`) backed by an `HttpOnly` session cookie.

---

## 5. Setup & Verification Commands

### Initial Environment Setup
```bash
# 1. Copy environment template and fill in Supabase DATABASE_URL, DIRECT_URL, and keys
cp .env.example .env

# 2. Install dependencies
npm install

# 3. Validate schema and generate Prisma 7 client (src/generated/prisma)
npx prisma validate
npx prisma generate
```

### Database Migration, RLS & Seeding (with live Supabase PostgreSQL)
```bash
# 4. Create & apply initial Prisma migration using DIRECT_URL (port 5432)
npx prisma migrate dev --name init

# 5. Apply idempotent CHECK constraints and Supabase RLS policies
psql "$DIRECT_URL" -f supabase/rls_policies.sql

# 6. Run idempotent seed script (1 admin, 2 customers, 4 categories, 10 products, WELCOME10 & FLAT200)
npx prisma db seed
```

### Offline Verification Commands (No Live DB Required)
```bash
npx prisma validate
npx prisma generate
npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script
npx tsc --noEmit
npm test
```
