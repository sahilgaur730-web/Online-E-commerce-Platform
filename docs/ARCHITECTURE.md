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
        RateLimit["RateLimitingFilter (Auth & Webhook)"]
        JWTFilter["Stateless JwtAuthenticationFilter"]
        IdempService["Database-Backed IdempotencyService"]
    end

    subgraph ApplicationLayer ["Spring Boot Core (3.3.4)"]
        Controllers["15 REST Controllers (DTO Boundaries)"]
        Services["Services, Mappers & @Scheduled Workers"]
        HikariPool["HikariCP Connection Pool"]
        CacheManager["Spring Cache (Redis / Simple + DB Fallback)"]
    end

    subgraph PersistenceLayer ["Persistence & Messaging Layer"]
        PostgreSQL[("PostgreSQL 16 (Flyway V1-V4 Schema)")]
        RedisStore[("Redis 7 (Distributed Cache)")]
        PaymentGateway["Payment Gateway Sandbox / Webhooks"]
    end

    SPA --> CORS
    MobileClient --> CORS
    CORS --> RateLimit
    RateLimit --> JWTFilter
    JWTFilter --> Controllers
    Controllers --> Services
    Services --> IdempService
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
| `com.shopkart.config` | Strongly typed `@ConfigurationProperties` (`JwtProperties`, `PaymentProperties`, `RateLimitProperties`, `CorsProperties`, `ShopkartProperties`, `StorageProperties`), Security, CORS, Cache + `CacheErrorHandler`, Async config | Zero hardcoded secrets; fail-fast validation in `prod` |
| `com.shopkart.controller` | 15 REST controllers: HTTP routing, status codes, `@Valid` request validation | Strictly returns `ApiResponse<DTO>`, never JPA entities or raw repositories |
| `com.shopkart.dto` | 35 Request & Response contracts | Decouples persistence from external API clients |
| `com.shopkart.entity` | 18 JPA persistence entities with constraints & indexes | `FetchType.LAZY` associations, `@Version` optimistic locking |
| `com.shopkart.model` | Domain enums (`Role`, `OrderStatus`, `PaymentStatus`) | Pure enum definitions |
| `com.shopkart.repository` | 18 Spring Data JPA repositories + `SalesAnalyticsJdbcDao` | `@EntityGraph` fetch graphs, pessimistic/optimistic locks, parameterized JDBC |
| `com.shopkart.service` | Modular domain services (`OrderService`, `OrderPricingService`, `OrderFulfillmentService`, `OrderMapper`, `ProductMapper`, `AnalyticsService`, `InventoryService`, `PaymentService`, `IdempotencyService`, etc.) | `@Transactional` boundaries, deterministic lock ordering, stock restoration |
| `com.shopkart.security` | `JwtUtils`, `JwtAuthenticationFilter`, `RateLimitingFilter`, `UserPrincipal`, `UserDetailsServiceImpl` | Stateless JWT authentication, fail-fast secret entropy checks |
| `com.shopkart.exception` | Centralized `@RestControllerAdvice` (`GlobalExceptionHandler`) | Uniform `ApiResponse` error payloads; zero stack trace leakage |

---

## 3. Relational Database Schema (Mermaid ER Diagram)

All **18 relational tables** strictly conform to Third Normal Form (3NF) with primary keys, foreign keys, `CHECK` constraints, unique constraints, and performance indexes managed by Flyway migrations (`V1` through `V4`).

```mermaid
erDiagram
    USERS ||--o{ ADDRESSES : "owns"
    USERS ||--o{ PRODUCTS : "sells"
    USERS ||--o{ ORDERS : "places"
    USERS ||--o{ SUB_ORDERS : "fulfills"
    USERS ||--o{ CART_ITEMS : "maintains"
    USERS ||--o{ WISHLIST_ITEMS : "saves"
    USERS ||--o{ REVIEWS : "writes"
    USERS ||--o{ NOTIFICATIONS : "receives"
    USERS ||--o{ IDEMPOTENCY_KEYS : "scopes"

    CATEGORIES ||--o{ CATEGORIES : "sub_categorizes"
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

    SUB_ORDERS ||--o{ ORDER_ITEMS : "packages"
    SUB_ORDERS ||--o{ ORDER_TRACKING : "milestones"

    USERS {
        bigint id PK
        varchar email UK
        varchar password
        varchar name
        varchar phone
        varchar role
        boolean active
        varchar store_name
        varchar store_description
        timestamp created_at
        timestamp updated_at
    }

    ADDRESSES {
        bigint id PK
        bigint user_id FK
        varchar full_name
        varchar phone
        varchar pincode
        varchar street_address
        varchar city
        varchar state
        varchar landmark
        varchar address_type
        boolean is_default
        timestamp created_at
    }

    CATEGORIES {
        bigint id PK
        varchar name UK
        varchar slug UK
        varchar description
        varchar icon_name
        varchar image_url
        int display_order
        bigint parent_id FK
        timestamp created_at
    }

    PRODUCTS {
        bigint id PK
        varchar title
        varchar sku UK
        varchar description
        varchar brand
        numeric price
        numeric original_price
        int discount_percentage
        int stock
        bigint version
        bigint category_id FK
        bigint seller_id FK
        double rating
        int rating_count
        int review_count
        varchar specifications
        boolean featured
        boolean deal_of_the_day
        boolean top_offer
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
        numeric total_amount
        numeric discount_amount
        numeric delivery_fee
        numeric tax_amount
        numeric final_amount
        varchar payment_method
        varchar payment_status
        varchar payment_transaction_id
        varchar order_status
        varchar shipping_address_snapshot
        varchar tracking_number
        varchar cancellation_reason
        timestamp created_at
        timestamp updated_at
    }

    SUB_ORDERS {
        bigint id PK
        varchar sub_order_number UK
        bigint order_id FK
        bigint seller_id FK
        varchar status
        numeric subtotal
        numeric shipping_fee
        varchar tracking_number
        varchar carrier
        varchar cancellation_reason
        timestamp created_at
        timestamp updated_at
    }

    ORDER_ITEMS {
        bigint id PK
        bigint order_id FK
        bigint sub_order_id FK
        bigint product_id FK
        varchar product_name
        varchar product_image_url
        numeric price
        int quantity
        numeric subtotal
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
        varchar idempotency_key UK
        varchar payment_method
        numeric amount
        varchar currency
        varchar gateway_order_id
        varchar gateway_transaction_id
        varchar gateway_payment_id
        varchar gateway_signature
        varchar status
        varchar failure_reason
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

    REVIEWS {
        bigint id PK
        bigint product_id FK
        bigint user_id FK
        int rating
        varchar title
        varchar comment
        boolean verified_purchase
        timestamp created_at
    }

    WISHLIST_ITEMS {
        bigint id PK
        bigint user_id FK
        bigint product_id FK
        timestamp created_at
    }

    NOTIFICATIONS {
        bigint id PK
        bigint user_id FK
        varchar title
        varchar message
        varchar type
        boolean is_read
        timestamp created_at
    }

    AUDIT_LOGS {
        bigint id PK
        varchar action
        varchar performed_by
        varchar details
        varchar entity_type
        bigint entity_id
        timestamp timestamp
    }

    FLASH_DEALS {
        bigint id PK
        bigint product_id FK
        numeric deal_price
        numeric original_price
        int discount_percentage
        timestamp start_time
        timestamp end_time
        int stock_limit
        int sold_count
        boolean active
        bigint version
        timestamp created_at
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
   - Multi-item checkout requests sort cart items deterministically by `productId ASC` before deducting inventory. This guarantees that two concurrent buyers with overlapping carts (e.g., Cart A: [Prod 1, Prod 2], Cart B: [Prod 2, Prod 1]) never encounter circular lock graph deadlocks.

2. **Optimistic Locking (`@Version`):**
   - Catalog products and flash deals maintain optimistic version columns (`products.version`, `flash_deals.version`). If two threads attempt concurrent inventory deduction on the final available item, Hibernate detects a version mismatch and raises `ObjectOptimisticLockingFailureException` (mapped to HTTP `409 Conflict`), preventing lost updates and overselling.

3. **Mandatory Transaction Boundaries (`Propagation.MANDATORY`):**
   - Stock modifications (`deductStock`, `restoreStock`) require an enclosing transaction. If an order placement fails midway, the transaction immediately rolls back and stock levels remain consistent.

4. **Automated Stock Restoration on Payment Failure & Expiry:**
   - On explicit gateway decline or webhook `payment.failed`, `PaymentService.handlePaymentFailure` immediately restores stock for all order items in deterministic product-ID order and marks sub-orders as `CANCELLED`.
   - Stale unpaid orders are automatically scavenged and cancelled after 15 minutes by `@Scheduled OrderExpirationScheduler`, restoring stock cleanly.

5. **Replay-Proof Idempotency:**
   - `IdempotencyService` enforces unique `(user_id, idempotency_key)` constraints backed by PostgreSQL. Retried checkouts or duplicate payment verifications return cached responses without duplicate charges or stock deduction.
   - Incoming gateway webhooks verify HMAC-SHA256 signatures before parsing, validate capture amount/currency/gateway order binding, and ledger event IDs into `webhook_events` to reject replay attacks.
