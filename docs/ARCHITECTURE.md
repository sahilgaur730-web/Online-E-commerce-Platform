# ShopKart System Architecture & Database Design

## 1. System Architecture Overview

ShopKart is an enterprise-grade, multi-seller e-commerce web platform engineered with **Spring Boot 3.3.4 (Java 17)**, **PostgreSQL 16**, **Redis 7**, and a modern **React 19** frontend.

```mermaid
flowchart TD
    subgraph ClientLayer ["Client Layer"]
        SPA["React 19 SPA (Vite + Tailwind v4)"]
        MobileClient["Mobile & Tablet Web"]
    end

    subgraph SecurityBoundary ["Security & Gateway Layer"]
        CORS["Strict Origin CORS Filter"]
        JWTFilter["Stateless JwtAuthenticationFilter"]
        IdempFilter["Database-Backed Idempotency Engine"]
    end

    subgraph ApplicationLayer ["Spring Boot Core (3.3.4)"]
        Controllers["REST Controllers (DTO Boundaries)"]
        Services["Business Services (@Transactional Boundaries)"]
        HikariPool["HikariCP Connection Pool"]
        CacheManager["Spring Cache (Redis / Simple)"]
    end

    subgraph PersistenceLayer ["Persistence & Messaging Layer"]
        PostgreSQL[("PostgreSQL 16 (Flyway V1-V4 Schema)")]
        RedisStore[("Redis 7 (Distributed Cache & Locks)")]
        PaymentGateway["Payment Gateway Sandbox / Webhooks"]
    end

    SPA --> CORS
    MobileClient --> CORS
    CORS --> JWTFilter
    JWTFilter --> IdempFilter
    IdempFilter --> Controllers
    Controllers --> Services
    Services --> CacheManager
    CacheManager --> RedisStore
    Services --> HikariPool
    HikariPool --> PostgreSQL
    Services --> PaymentGateway
    PaymentGateway -.->|"HMAC-SHA256 Webhook"| Controllers
```

---

## 2. Layered Package Architecture

The backend follows a strict, single-responsibility modular structure:

| Package | Responsibility | Rule |
| :--- | :--- | :--- |
| `com.shopkart.config` | Strongly typed properties, Security, CORS, Cache, Async config | Zero hardcoded values; fail-fast validation |
| `com.shopkart.controller` | HTTP routing, status codes, input `@Valid` validation | Strictly returns `ApiResponse<DTO>`, never entities |
| `com.shopkart.dto` | Request & Response contracts | Decouples persistence from external clients |
| `com.shopkart.entity` | JPA persistence models with constraints & indexes | Audited (`createdAt`, `updatedAt`), `@Version` locking |
| `com.shopkart.repository`| Spring Data JPA repositories & JDBC analytics DAOs | Strict parameterized queries, pessimistic/optimistic locks |
| `com.shopkart.service` | Transactional business logic, orchestration | `@Transactional`, deterministic sorting, stock restoration |
| `com.shopkart.security` | JWT token provider, UserPrincipal, RBAC evaluators | Stateless authentication, secret strength checks |
| `com.shopkart.exception`| Centralized `@RestControllerAdvice` error handler | RFC-7807 compliant payloads; zero stack trace leakage |

---

## 3. Relational Database Schema (Mermaid ER Diagram)

All tables strictly conform to Third Normal Form (3NF) with primary keys, cascading foreign keys, check constraints, and performance indexes managed by Flyway migrations (`V1` through `V4`).

```mermaid
erDiagram
    USERS ||--o{ ADDRESSES : "owns"
    USERS ||--o{ PRODUCTS : "sells"
    USERS ||--o{ ORDERS : "places"
    USERS ||--o{ CART_ITEMS : "stores"
    USERS ||--o{ WISHLIST_ITEMS : "saves"
    USERS ||--o{ REVIEWS : "writes"
    USERS ||--o{ NOTIFICATIONS : "receives"
    USERS ||--o{ IDEMPOTENCY_KEYS : "scopes"

    CATEGORIES ||--o{ CATEGORIES : "sub-categorizes"
    CATEGORIES ||--o{ PRODUCTS : "classifies"

    PRODUCTS ||--o{ PRODUCT_IMAGES : "displays"
    PRODUCTS ||--o{ ORDER_ITEMS : "purchased_in"
    PRODUCTS ||--o{ CART_ITEMS : "added_to"
    PRODUCTS ||--o{ WISHLIST_ITEMS : "wishlisted_in"
    PRODUCTS ||--o{ REVIEWS : "evaluated_in"
    PRODUCTS ||--o{ FLASH_DEALS : "featured_in"

    ORDERS ||--o{ ORDER_ITEMS : "contains"
    ORDERS ||--o{ SUB_ORDERS : "splits_into"
    ORDERS ||--o{ ORDER_TRACKING : "tracked_by"
    ORDERS ||--o{ PAYMENT_TRANSACTIONS : "settled_via"

    SUB_ORDERS ||--o{ ORDER_TRACKING : "has_milestones"

    USERS {
        bigint id PK
        varchar email UK
        varchar password
        varchar name
        varchar phone
        varchar role
        boolean active
        varchar store_name
        timestamp created_at
        timestamp updated_at
    }

    ADDRESSES {
        bigint id PK
        bigint user_id FK
        varchar full_name
        varchar phone
        varchar address_line1
        varchar city
        varchar state
        varchar postal_code
        varchar country
        boolean is_default
    }

    CATEGORIES {
        bigint id PK
        varchar name UK
        varchar slug UK
        bigint parent_id FK
        varchar icon_name
        varchar image_url
        int display_order
    }

    PRODUCTS {
        bigint id PK
        varchar title
        varchar sku UK
        numeric price
        numeric original_price
        int discount_percentage
        int stock
        bigint category_id FK
        bigint seller_id FK
        boolean featured
        boolean deal_of_the_day
        boolean top_offer
        bigint version
        timestamp created_at
        timestamp updated_at
    }

    PRODUCT_IMAGES {
        bigint id PK
        bigint product_id FK
        varchar image_url
        boolean is_primary
        int display_order
    }

    ORDERS {
        bigint id PK
        varchar order_number UK
        bigint buyer_id FK
        bigint address_id FK
        numeric total_amount
        numeric discount_amount
        numeric delivery_fee
        numeric tax_amount
        numeric final_amount
        varchar order_status
        varchar payment_status
        varchar payment_method
        varchar payment_transaction_id
        timestamp created_at
        timestamp updated_at
    }

    ORDER_ITEMS {
        bigint id PK
        bigint order_id FK
        bigint product_id FK
        varchar product_title
        numeric price
        int quantity
        numeric subtotal
    }

    SUB_ORDERS {
        bigint id PK
        varchar sub_order_number UK
        bigint order_id FK
        bigint seller_id FK
        numeric total_amount
        varchar status
        timestamp created_at
    }

    ORDER_TRACKING {
        bigint id PK
        bigint order_id FK
        bigint sub_order_id FK
        varchar status
        varchar title
        varchar description
        timestamp timestamp
    }

    PAYMENT_TRANSACTIONS {
        bigint id PK
        bigint order_id FK
        varchar transaction_ref UK
        varchar gateway_order_id
        varchar gateway_payment_id
        varchar gateway_signature
        numeric amount
        varchar status
        timestamp created_at
        timestamp updated_at
    }

    CART_ITEMS {
        bigint id PK
        bigint user_id FK
        bigint product_id FK
        int quantity
        timestamp created_at
        timestamp updated_at
    }

    FLASH_DEALS {
        bigint id PK
        bigint product_id FK
        numeric deal_price
        int stock_limit
        int sold_count
        boolean active
        bigint version
        timestamp start_time
        timestamp end_time
    }

    IDEMPOTENCY_KEYS {
        bigint id PK
        bigint user_id FK
        varchar idempotency_key
        varchar operation_type
        text response_payload
        timestamp created_at
        timestamp expires_at
    }

    WEBHOOK_EVENTS {
        bigint id PK
        varchar event_id UK
        varchar event_type
        text payload
        timestamp created_at
    }
```

---

## 4. Transaction Boundaries & Concurrency Safeguards

1. **Deadlock Prevention via Deterministic Ordering:**
   - Multi-item checkout requests sort cart items deterministically by `productId ASC` before deducting inventory. This guarantees that two concurrent buyers with overlapping carts (e.g., Cart A: [Prod 1, Prod 2], Cart B: [Prod 2, Prod 1]) never encounter circular database or lock graph deadlocks.

2. **Optimistic Locking (`@Version`):**
   - Catalog products and flash deals maintain optimistic version columns (`products.version`, `flash_deals.version`). If two threads attempt concurrent inventory deduction on the final available item, Hibernate detects a version mismatch and raises an `ObjectOptimisticLockingFailureException`, preventing lost updates and overselling.

3. **Mandatory Transaction Boundaries (`Propagation.MANDATORY`):**
   - Stock modifications (`deductStock`, `restoreStock`) require an enclosing transaction. If an order placement fails midway (e.g., during payment intent creation or address validation), the transaction immediately rolls back and stock levels remain consistent.

4. **Automated Stock Restoration on Payment Failure & Expiry:**
   - On explicit gateway decline or webhook `payment.failed`, `PaymentService.handlePaymentFailure` immediately restores stock for all order items and marks sub-orders as `CANCELLED`.
   - Stale unpaid orders are automatically scavenged and cancelled after 15 minutes by `@Scheduled OrderExpirationScheduler`, restoring stock cleanly.

5. **Replay-Proof Idempotency:**
   - `IdempotencyService` enforces unique `(user_id, idempotency_key)` constraints backed by PostgreSQL. Retried checkouts or duplicate payment verifications return cached responses without duplicate charges or stock deduction.
   - Incoming gateway webhooks verify HMAC-SHA256 signatures before parsing and ledger event IDs into `webhook_events` to reject replay attacks.
