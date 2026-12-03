# ShopKart — Enterprise Multi-Role E-Commerce Platform

[![Java 17+](https://img.shields.io/badge/Java-17%2B-ED8B00?style=for-the-badge&logo=openjdk&logoColor=white)](https://www.oracle.com/java/)
[![Spring Boot 3.3.4](https://img.shields.io/badge/Spring_Boot-3.3.4-6DB33F?style=for-the-badge&logo=springboot&logoColor=white)](https://spring.io/projects/spring-boot)
[![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-316192?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![Docker Ready](https://img.shields.io/badge/Docker-Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
[![Build & Test](https://img.shields.io/badge/Automated_Tests-137%2F137_Passed-brightgreen?style=for-the-badge&logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](LICENSE)

ShopKart is a modular, production-grade multi-seller e-commerce application engineered with **Spring Boot 3.3.4 (Java 17)**, **PostgreSQL 16** (with Flyway `V1`–`V4` migrations), **Redis 7** caching with resilient DB fallback, and a responsive web client powered by **React 19** and **Tailwind CSS v4**.

### Live Workflow Highlights
- **End-to-End Multi-Seller Storefront:** Buyers browse a paginated/filtered catalog, manage wishlists and addresses, add items to cart, place multi-seller orders partitioned into vendor `SubOrder` packages, and track delivery milestones.
- **Zero-Overselling Transactional Checkout:** Cart checkout sorts items deterministically by `productId ASC` to prevent deadlocks, enforces `@Version` optimistic locking (`409 Conflict` on collision), supports DB-backed `Idempotency-Key` deduplication, and rolls back atomically on failure.
- **Zero-Trust Cryptographic Payment Flow:** Payment verification ignores client-supplied success flags, computes constant-time HMAC-SHA256 (`MessageDigest.isEqual`) against persisted `PENDING` gateway intents, enforces capture amount/currency/gateway-order binding on webhooks, and auto-restores stock for expired (`15m`) or failed payments.
- **Hardened Security & Profile Isolation:** Stateless JWT authentication with startup fail-fast entropy validation, per-IP rate limiting on auth and webhook endpoints, strict CORS allowlisting, magic-byte file upload validation, and `@Profile("dev")` isolation for H2 console, Actuator health, and seed data (with `/swagger-ui/**`, `/v3/api-docs/**`, `/h2-console/**`, and `/actuator/**` denied in `prod`).

---

## 📑 Table of Contents

- [Executive Overview & Tech Stack](#-executive-overview--tech-stack)
- [System Architecture & Module Boundaries](#-system-architecture--module-boundaries)
- [Project Directory Tree](#-project-directory-tree)
- [Database Design & Mermaid ER Diagram](#-database-design--mermaid-er-diagram)
- [System Workflow & Mermaid Sequence Diagram](#-system-workflow--mermaid-sequence-diagram)
- [Environment Configuration Matrix](#-environment-configuration-matrix)
- [Build, Test & Run Guide](#-build-test--run-guide)
- [Key API Endpoints & Security Architecture](#-key-api-endpoints--security-architecture)
- [Compliance & Quality Matrix](#-compliance--quality-matrix)
- [UI/UX Screenshots](#-uiux-screenshots)
- [Team Members & Contributions](#-team-members--contributions)
- [License](#-license)

---

## 🏛 Executive Overview & Tech Stack

### Core Technology Matrix

| Layer | Technology | Version | Purpose & Rationale |
|---|---|---|---|
| **Backend Runtime** | Java OpenJDK | 17 LTS+ | Enforced via Maven Compiler `--release 17` and Maven Enforcer `[17,)`. |
| **Backend Framework** | Spring Boot | 3.3.4 | Modular monolith DI, declarative `@Transactional` boundaries, Web MVC, Actuator. |
| **Security Layer** | Spring Security 6 + JJWT | 6.3.x / 0.12.6 | Stateless JWT auth, RBAC (`BUYER`, `SELLER`, `ADMIN`), `RateLimitingFilter`, security headers, `prod` lockdown. |
| **Primary Persistence** | PostgreSQL | 16 | ACID-compliant relational persistence in `prod` (`postgres:16-alpine` via Docker Compose). |
| **In-Memory Persistence** | H2 Database | 2.2.x | Embedded PostgreSQL-mode database for zero-dependency `dev` and hermetic `test` execution. |
| **Connection Pooling** | HikariCP | 5.1.x | Dedicated connection pools (`max=10` in dev/test, `max=20, minIdle=10` in prod). |
| **Schema Migrations** | Flyway | 10.x | Version-controlled SQL migrations `V1`–`V4` verified by `hibernate.ddl-auto: validate`. |
| **ORM / Data Access** | Spring Data JPA / Hibernate | 6.5.x | `FetchType.LAZY` entities, `@EntityGraph` fetch graphs, `@Version` optimistic locking. |
| **Analytical Reporting** | Raw JDBC (`java.sql.*`) | Native | `SalesAnalyticsJdbcDao` executing parameterized SQL aggregations for admin dashboards. |
| **Caching Layer** | Spring Cache + Redis | Redis 7 | 10-minute TTL distributed cache in `prod` with `CacheErrorHandler` DB fallback. |
| **Payment Gateway** | Razorpay Java SDK | 1.4.3 | Payment intent creation, webhook ingestion, and constant-time HMAC-SHA256 verification. |
| **Code Quality & Coverage** | Checkstyle + JaCoCo | 3.3.1 / 0.8.16 | Enforced code style checks (`failsOnError=true`) and automatic HTML/CSV/XML coverage reports. |
| **Frontend Runtime** | Node.js / Vite | Node 20+ / Vite 8 | Fast HMR and optimized production asset bundling. |
| **Frontend Framework** | React + OxLint | 19.2.x / 1.81.0 | Component UI with `AuthContext`, `CartContext`, `ToastContext`, and zero-warning linting. |
| **Styling & Tokens** | Tailwind CSS | v4.3.x | `@theme` design tokens (`--color-sk-navy`, `--color-sk-orange`, `--color-sk-green`, `--color-sk-surface`). |
| **CI / CD Pipeline** | GitHub Actions | v4 | `.github/workflows/ci.yml` running `./mvnw -B clean verify`, JaCoCo upload, frontend lint/tests/build. |
| **Containerization** | Docker & Docker Compose | 24+ | Multi-stage non-root backend & Nginx frontend containers with PostgreSQL 16 and Redis 7. |

---

## 🏗 System Architecture & Module Boundaries

ShopKart enforces strict separation of concerns across decoupled architectural boundaries (see also [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)):

```mermaid
flowchart TD
    subgraph ClientLayer ["Client Layer (React 19 + Tailwind v4)"]
        Desktop["Desktop 1280px+"]
        Tablet["Tablet 768px"]
        Mobile["Mobile 375px"]
    end

    subgraph SecurityBoundary ["Security & Gateway Layer"]
        CORS["Strict Origin CORS Filter"]
        RateLimit["RateLimitingFilter (Auth & Webhook)"]
        JWTFilter["Stateless JwtAuthenticationFilter"]
        SecHeaders["CSP / HSTS / X-Frame-Options / nosniff"]
    end

    subgraph ControllerLayer ["Controller Layer (15 REST Controllers)"]
        Controllers["Auth • Product • Category • Cart • Order • Payment • Deal • Wishlist • Review • Address • Notification • Seller • Admin"]
    end

    subgraph ServiceLayer ["Service & Domain Layer (@Transactional + @Version)"]
        OrderStack["OrderService • OrderPricingService • OrderFulfillmentService • OrderMapper"]
        DomainServices["InventoryService • PaymentService • IdempotencyService • FlashDealService • ProductService • FileUploadService • AnalyticsService"]
        Workers["OrderExpirationScheduler (@Scheduled) • AsyncInvoiceGeneratorService (@Async)"]
    end

    subgraph DataLayer ["Persistence & Caching Layer"]
        JPA["18 JPA Repositories (@EntityGraph + Pessimistic/Optimistic Locks)"]
        JDBC["SalesAnalyticsJdbcDao (Raw PreparedStatement SQL)"]
        Cache["Redis 7 Cache / Simple Cache + CacheErrorHandler DB Fallback"]
        DB[("PostgreSQL 16 (Prod) / H2 PostgreSQL Mode (Dev/Test)")]
    end

    Desktop --> CORS
    Tablet --> CORS
    Mobile --> CORS
    CORS --> RateLimit
    RateLimit --> JWTFilter
    JWTFilter --> SecHeaders
    SecHeaders --> Controllers
    Controllers -->|"DTOs Only (ApiResponse<T>)"| OrderStack
    Controllers -->|"DTOs Only (ApiResponse<T>)"| DomainServices
    OrderStack --> Workers
    OrderStack --> JPA
    DomainServices --> JPA
    DomainServices --> JDBC
    DomainServices --> Cache
    JPA --> DB
    JDBC --> DB
```

---

## 📁 Project Directory Tree

```text
E-COMM/
├── .github/
│   ├── PULL_REQUEST_TEMPLATE.md               # PR quality and testing checklist
│   └── workflows/
│       └── ci.yml                             # GitHub Actions CI: ./mvnw -B clean verify + JaCoCo + Frontend
├── .gitignore                                 # Ignores .env, target/, dist/, node_modules/, IDE & OS files
├── .env.example                               # Documented environment variable template (safe placeholders)
├── mvnw & mvnw.cmd                            # Root Maven Wrapper delegating to backend/pom.xml
├── .mvn/wrapper/maven-wrapper.properties      # Official Apache Maven 3.9.16 wrapper config
├── docker-compose.yml                         # Production stack: PostgreSQL 16, Redis 7, Backend, Nginx Frontend
├── docs/
│   └── ARCHITECTURE.md                        # System architecture, 18-entity ER diagram, concurrency safeguards
├── CONTRIBUTING.md                            # Branching strategy, Conventional Commits, local verify guide
├── README.md                                  # Root documentation single source of truth
├── e2e/
│   ├── run-e2e.mjs                            # Self-contained live backend + frontend dist E2E runner
│   ├── helpers.mjs                            # HMAC, JWT, and HTTP helper utilities
│   └── tier1-features.test.mjs ... tier4-scenarios.test.mjs  # 4-tier E2E API & SPA suites
├── backend/
│   ├── Dockerfile                             # Multi-stage JDK 17 build -> non-root JRE 17 runtime
│   ├── pom.xml                                # Spring Boot 3.3.4, Enforcer, Checkstyle, Surefire, Failsafe, JaCoCo 0.8.16
│   ├── checkstyle.xml                         # Checkstyle rules (no tabs, no star imports, braces, naming)
│   ├── mvnw, mvnw.cmd & .mvn/                 # Module-local Maven Wrapper
│   └── src/
│       ├── main/
│       │   ├── java/com/shopkart/
│       │   │   ├── common/                    # ApiResponse<T> envelope
│       │   │   ├── config/                    # SecurityConfig, CacheConfig, AsyncConfig, WebMvcConfig & properties/*
│       │   │   ├── controller/                # 15 REST Controllers (Address, Admin, Auth, Cart, Category, Deal, Notification, Order, Payment, Product, Review, SellerDashboard, SellerProduct, SellerUpload, Wishlist)
│       │   │   ├── dto/                       # 35 Validated Request/Response DTOs
│       │   │   ├── entity/                    # 18 Normalized JPA Entities (FetchType.LAZY, @Version, @Table indexes)
│       │   │   ├── exception/                 # GlobalExceptionHandler (@RestControllerAdvice), BadRequestException, ResourceNotFoundException
│       │   │   ├── init/                      # DataInitializer (strictly @Profile({"dev", "test"}))
│       │   │   ├── model/                     # Domain Enums (Role, OrderStatus, PaymentStatus)
│       │   │   ├── repository/                # 18 JPA Repositories + jdbc/SalesAnalyticsJdbcDao
│       │   │   ├── security/                  # JwtUtils, JwtAuthenticationFilter, RateLimitingFilter, UserPrincipal, UserDetailsServiceImpl
│       │   │   └── service/                   # 24 Domain Services, Mappers & Schedulers (OrderService, OrderPricingService, OrderFulfillmentService, OrderMapper, ProductMapper, AnalyticsService, InventoryService, PaymentService, IdempotencyService, FlashDealService, FileUploadService, etc.)
│       │   └── resources/
│       │       ├── application.yml            # Baseline config (no default dev profile; optional .env import)
│       │       ├── application-dev.yml        # Dev profile (H2, H2 console & Actuator health enabled)
│       │       ├── application-prod.yml       # Prod profile (PostgreSQL, Redis, strict lockdown)
│       │       ├── logback-spring.xml         # Profile-scoped structured SLF4J/Logback logging
│       │       └── db/migration/              # Flyway SQL scripts (V1__init_schema.sql .. V4__constraints_indexes_and_sku.sql)
│       └── test/
│           ├── java/com/shopkart/             # 18 JUnit 5 integration, security & concurrency test suites (137 tests)
│           └── resources/application-test.yml # Isolated H2 PostgreSQL-mode test profile
└── frontend/
    ├── Dockerfile & nginx.conf                # Multi-stage Node 20 build -> Nginx SPA + /api/ reverse proxy
    ├── package.json                           # React 19, Vite 8, Tailwind CSS v4, OxLint
    └── src/
        ├── index.css                          # Tailwind CSS v4 @theme tokens & responsive utilities
        ├── api/client.js                      # Fetch client with 15s AbortController timeout & 401 session cleanup
        ├── context/                           # AuthContext, CartContext, ToastContext
        ├── components/                        # Navbar, Footer, HeroCarousel, CategoryBar, ProductCard, StoryHighlights, ConfirmModal, LoginModal, etc.
        ├── pages/                             # HomePage, CatalogPage, ProductDetailPage, CartPage, CheckoutPage, OrdersPage, OrderDetailPage, WishlistPage, ProfilePage, SellerPortalPage, AdminDashboardPage
        ├── utils/                             # focusTrap.js, imageFallback.js
        └── test/                              # 6 Node test suites (CheckoutChallenge, CheckoutRenderChallenge, HeroCarouselImages, LoginModalVerification, M3EmpiricalVerification, StoryHighlightsDirectNav)
```

---

## 🗄 Database Design & Mermaid ER Diagram

ShopKart persists **18 normalized JPA entities** managed by Flyway migrations (`V1`–`V4`) and validated at boot via `spring.jpa.hibernate.ddl-auto: validate`.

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

    CATEGORIES ||--o{ CATEGORIES : "parent_of"
    CATEGORIES ||--o{ PRODUCTS : "classifies"

    PRODUCTS ||--o{ PRODUCT_IMAGES : "has"
    PRODUCTS ||--o{ ORDER_ITEMS : "referenced_in"
    PRODUCTS ||--o{ CART_ITEMS : "reserved_in"
    PRODUCTS ||--o{ WISHLIST_ITEMS : "saved_in"
    PRODUCTS ||--o{ REVIEWS : "rated_by"
    PRODUCTS ||--o{ FLASH_DEALS : "promoted_in"

    ORDERS ||--|{ ORDER_ITEMS : "contains"
    ORDERS ||--|{ SUB_ORDERS : "partitions_into"
    ORDERS ||--o{ ORDER_TRACKING : "tracked_by"
    ORDERS ||--o{ PAYMENT_TRANSACTIONS : "settled_via"

    SUB_ORDERS ||--|{ ORDER_ITEMS : "packages"
    SUB_ORDERS ||--o{ ORDER_TRACKING : "milestones"

    USERS {
        bigint id PK
        varchar name
        varchar email UK
        varchar password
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
        varchar pincode
        varchar street_address
        varchar city
        varchar state
        varchar address_type
        boolean is_default
    }

    CATEGORIES {
        bigint id PK
        varchar name UK
        varchar slug UK
        bigint parent_id FK
        int display_order
    }

    PRODUCTS {
        bigint id PK
        varchar title
        varchar sku UK
        varchar brand
        numeric price
        numeric original_price
        int discount_percentage
        int stock
        bigint version
        bigint category_id FK
        bigint seller_id FK
        boolean featured
        boolean deal_of_the_day
        boolean top_offer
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
        varchar order_status
        varchar shipping_address_snapshot
        timestamp created_at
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
    }

    ORDER_ITEMS {
        bigint id PK
        bigint order_id FK
        bigint sub_order_id FK
        bigint product_id FK
        varchar product_name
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

    CART_ITEMS {
        bigint id PK
        bigint user_id FK
        bigint product_id FK
        int quantity
    }

    REVIEWS {
        bigint id PK
        bigint product_id FK
        bigint user_id FK
        int rating
        varchar comment
        boolean verified_purchase
    }

    WISHLIST_ITEMS {
        bigint id PK
        bigint user_id FK
        bigint product_id FK
    }

    NOTIFICATIONS {
        bigint id PK
        bigint user_id FK
        varchar title
        varchar message
        varchar type
        boolean is_read
    }

    AUDIT_LOGS {
        bigint id PK
        varchar action
        varchar performed_by
        varchar entity_type
        bigint entity_id
        timestamp timestamp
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

    PAYMENT_TRANSACTIONS {
        bigint id PK
        bigint order_id FK
        varchar idempotency_key UK
        varchar gateway_order_id
        varchar gateway_payment_id
        varchar gateway_signature
        numeric amount
        varchar currency
        varchar status
    }

    IDEMPOTENCY_KEYS {
        bigint id PK
        bigint user_id FK
        varchar idempotency_key
        varchar operation_type
        text response_payload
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

> **Note:** Full column-level details and database `CHECK` constraints (`price >= 0`, `stock >= 0`, `quantity > 0`, `final_amount >= 0`, unique `(user_id, product_id)` cart constraint, and unique `(user_id, idempotency_key)` constraint) are defined in [`V1__init_schema.sql`](backend/src/main/resources/db/migration/V1__init_schema.sql) through [`V4__constraints_indexes_and_sku.sql`](backend/src/main/resources/db/migration/V4__constraints_indexes_and_sku.sql).

---

## 🔄 System Workflow & Mermaid Sequence Diagram

The sequence below illustrates idempotent order placement, `@Version` optimistic locking stock deduction, persistent payment intent generation, constant-time HMAC-SHA256 signature verification, and authenticated webhook handling:

```mermaid
sequenceDiagram
    autonumber
    actor Buyer as Buyer Client (React 19)
    participant OC as OrderController
    participant OS as OrderService
    participant IS as InventoryService
    participant DB as PostgreSQL / H2 Database
    participant PC as PaymentController
    participant PS as PaymentService
    participant IDEM as IdempotencyService
    participant RZP as Razorpay Gateway

    Buyer->>OC: POST /api/orders (Idempotency-Key, shippingAddressId, paymentMethod)
    OC->>OS: createOrder(userId, req)
    OS->>IDEM: getExistingOrder(userId, key)
    alt Cached Order Found
        IDEM-->>OC: 200 OK (Cached OrderDto - No Double Deduction)
    else New Checkout Transaction
        OS->>OS: Sort cart items by productId ASC (deadlock prevention)
        OS->>IS: deductStock(productId, quantity)
        alt Stock Insufficient or @Version Conflict
            IS-->>OC: 400 Bad Request / 409 Conflict (Atomic Rollback)
        else Stock Deducted
            OS->>DB: Persist Order (PLACED/PENDING), OrderItems, SubOrders, clear Cart
            OS->>IDEM: recordOrder(userId, key, orderDto)
            OS-->>OC: 200 OK (OrderDto)
        end
    end

    Buyer->>PC: POST /api/payments/create-intent (orderId)
    PC->>PS: createPaymentIntent(userId, req)
    PS->>RZP: orders.create(amountPaise, "INR", receipt)
    PS->>DB: Persist PaymentTransaction (PENDING, gateway_order_id)
    PS-->>Buyer: 200 OK (PaymentResponse)

    Buyer->>PC: POST /api/payments/verify (Idempotency-Key, orderId, txnId, signature)
    PC->>PS: verifyPayment(userId, req)
    PS->>PS: Constant-time HMAC-SHA256(persistedGatewayOrderId + "|" + txnId, secret)
    alt Invalid Signature
        PS-->>Buyer: 400 Bad Request
    else Valid Signature
        PS->>DB: Update Order (PAID/CONFIRMED), SubOrders, PaymentTransaction, Tracking
        PS-->>Buyer: 200 OK (PaymentResponse PAID)
    end

    RZP->>PC: POST /api/payments/webhook (X-Razorpay-Signature, Raw JSON)
    PC->>PS: processWebhook(payload, signature)
    PS->>PS: verifyWebhookSignature BEFORE JSON parse
    alt Invalid Signature
        PS-->>RZP: 401 Unauthorized
    else Valid Signature
        PS->>DB: Validate amount/currency/order binding & ledger event in webhook_events
        PS-->>RZP: 200 OK
    end
```

---

## ⚙️ Environment Configuration Matrix

All secrets and environment-specific settings are externalized. Copy `.env.example` to `.env` before running locally or via Docker Compose.

| # | Environment Variable | Dev Default (`dev`) | Production Requirement (`prod`) | Purpose |
|---|---|---|---|---|
| 1 | `SPRING_PROFILES_ACTIVE` | *(must be explicit)* | `prod` | Selects `dev`, `prod`, or `test`. Never defaults silently to `dev`. |
| 2 | `PORT` / `SERVER_PORT` | `8080` | `8080` | HTTP listening port for Spring Boot Tomcat. |
| 3 | `DB_URL` (`SPRING_DATASOURCE_URL`) | Embedded H2 PostgreSQL mode | `jdbc:postgresql://postgres:5432/shopkart` | JDBC database URL (`prod` requires real PostgreSQL). |
| 4 | `DB_USERNAME` / `DB_PASSWORD` | `sa` / *(empty)* | Non-empty strong DB credentials | Database credentials; `prod` fails fast if missing. |
| 5 | `JWT_SECRET` | Dev key or `.env` override | 256-bit+ high-entropy key (`openssl rand -hex 32`) | HMAC-SHA256 JWT signing key; `prod` rejects placeholders/low entropy. |
| 6 | `JWT_EXPIRATION_MS` | `86400000` | `86400000` (24h) | JWT access token validity window in milliseconds. |
| 7 | `PAYMENT_MOCK_ENABLED` | `true` (dev/test only) | `false` (strictly enforced) | `prod` refuses to boot if `PAYMENT_MOCK_ENABLED=true`. |
| 8 | `PAYMENT_SANDBOX_KEY` / `RAZORPAY_KEY_ID` | *(optional in mock dev)* | Live merchant key (`rzp_live_...`) | Gateway key ID (`prod` rejects placeholders & `rzp_test_`). |
| 9 | `PAYMENT_SANDBOX_SECRET` / `RAZORPAY_KEY_SECRET` | *(optional in mock dev)* | High-entropy gateway secret | HMAC callback verification secret (`prod` fails fast if weak/missing). |
| 10 | `PAYMENT_WEBHOOK_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | *(optional in mock dev)* | High-entropy webhook secret | `X-Razorpay-Signature` HMAC verification secret. |
| 11 | `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` | *(simple in-memory cache)* | `redis` / `6379` / password | Redis distributed cache connection in `prod`. |
| 12 | `CORS_ALLOWED_ORIGINS` / `FRONTEND_URL` | `http://localhost:5173,http://localhost:3000` | Explicit HTTPS domain(s) | Comma-separated CORS origin allowlist (wildcards stripped). |
| 13 | `TAX_RATE` / `TAX_INCLUSIVE` | `0.18` / `true` | Configurable decimal & mode | GST calculation rate and inclusive/exclusive pricing mode. |
| 14 | `ORDER_PENDING_TIMEOUT_MINUTES` | `15` | `15` | Expiration window for unpaid online orders before auto-restock. |
| 15 | `RATE_LIMIT_ENABLED` / `RATE_LIMIT_*` | `true` (60 auth / 120 webhook rpm) | `true` | In-memory bounded sliding-window rate limiter on `/api/auth/**` & webhook. |
| 16 | `UPLOAD_DIR` / `CLOUDINARY_*` / `AWS_*` | `uploads` | Local volume or S3/Cloudinary | Product image upload directory or optional cloud object store. |
| 17 | `LOG_LEVEL` | `DEBUG` (`com.shopkart`) | `INFO` | SLF4J/Logback verbosity configured in `logback-spring.xml`. |

---

## 🚀 Build, Test & Run Guide

### Prerequisites
- **JDK 17 or higher** (`java -version` returns `17+`)
- **Node.js 20+ and npm 10+** (`node -v`, `npm -v`)
- **Docker & Docker Compose** (optional, for PostgreSQL 16 + Redis 7 production stack)

### 1. Setup Environment Variables
```bash
cp .env.example .env
# Edit .env with your local values (dev mode only needs JWT_SECRET or uses application-dev.yml defaults)
```

### 2. Run Complete Backend Verification & JaCoCo Coverage (137 Tests, 0 External Services Needed)
The `test` profile uses isolated in-memory H2 (`MODE=PostgreSQL`) + Flyway `V1`–`V4` so tests run anywhere deterministically:

```bash
# Windows (PowerShell or Command Prompt)
.\mvnw.cmd -B clean verify

# Linux / macOS
./mvnw -B clean verify
```

**Expected Result:**
```text
[INFO] You have 0 Checkstyle violations.
[INFO] Tests run: 137, Failures: 0, Errors: 0, Skipped: 0
[INFO] Analyzed bundle 'shopkart-backend' with 127 classes
[INFO] BUILD SUCCESS
```

**View JaCoCo Coverage Report:**
Open `backend/target/site/jacoco/index.html` in your browser (or run `start backend\target\site\jacoco\index.html` on Windows / `open backend/target/site/jacoco/index.html` on macOS).

### 3. Run Frontend Linting, Tests & Production Build
```bash
cd frontend
npm ci
npm run lint
node --test src/test/*.mjs
npm run build
```

### 4. Run Full-Stack End-to-End (E2E) Verification Suite
After building the backend JAR (`.\mvnw.cmd -B clean verify`) and frontend bundle (`npm run build`), execute the 4-tier E2E suite:
```bash
node e2e/run-e2e.mjs
```

### 5. Run the Application

#### Development Mode (Embedded H2 Database + H2 Console + Actuator)
```bash
# Windows
.\mvnw.cmd -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev

# Linux / macOS
./mvnw -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev
```
- Backend API: `http://localhost:8080/api`
- Actuator Health (`dev` only): `http://localhost:8080/actuator/health`
- H2 Console (`dev` only): `http://localhost:8080/h2-console` (`jdbc:h2:mem:shopkartdb`, user `sa`, blank password)

Start the React frontend dev server in another terminal:
```bash
cd frontend
npm run dev
```
- Frontend URL: `http://localhost:5173`

#### Production Mode (Docker Compose: PostgreSQL 16 + Redis 7 + Backend + Nginx Frontend)
```bash
cp .env.example .env
# Populate DB_PASSWORD, JWT_SECRET (openssl rand -hex 32), Razorpay prod keys, and CORS_ALLOWED_ORIGINS in .env
docker compose up -d --build
```

---

## 📡 Key API Endpoints & Security Architecture

### Security Architecture Summary
- **Secret Management:** All secrets (`JWT_SECRET`, `PAYMENT_SANDBOX_*`, `PAYMENT_WEBHOOK_SECRET`, `DB_PASSWORD`) are injected via environment variables with `@ConfigurationProperties` startup fail-fast validation (`JwtProperties`, `PaymentProperties`) rejecting weak, short, or placeholder values in `prod`.
- **Profile-Restricted Dev Endpoints:** `/h2-console/**`, `/actuator/**`, `DataInitializer`, and `PAYMENT_MOCK_ENABLED` are strictly restricted to `dev`/`test`, and `/swagger-ui/**`, `/v3/api-docs/**`, `/h2-console/**`, and `/actuator/**` return `401`/`403` (with `DataInitializer` bean omitted) under `prod`.
- **Response & Error Hygiene:** `GlobalExceptionHandler` returns uniform `ApiResponse<T>` error JSON with `server.error.include-stacktrace: never`, ensuring zero stack-trace leakage.
- **Transport & Filter Defenses:** `RateLimitingFilter` throttles auth/webhook floods (`429`), `SecurityConfig` emits `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Content-Security-Policy`, and `Strict-Transport-Security`, and `FileUploadService` enforces image magic bytes and path-traversal checks.

### Endpoint Summary
| Domain | Key Endpoints | Access Control |
|---|---|---|
| **Auth & Profile** | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PUT /api/auth/profile` | Public (`register`/`login`), Authenticated (`me`/`profile`) |
| **Catalog & Deals** | `GET /api/products`, `GET /api/products/{id}`, `GET /api/categories/**`, `GET /api/deals/active` | Public (`GET`) |
| **Cart & Wishlist** | `GET/POST/PUT/DELETE /api/cart/**`, `GET/POST /api/wishlist/**` | Authenticated (`BUYER` / User-scoped) |
| **Addresses & Notifications** | `GET/POST/PUT/DELETE /api/addresses/**`, `GET/PUT /api/notifications/**` | Authenticated + BOLA ownership (`403` cross-user) |
| **Orders & Checkout** | `POST /api/orders` (`Idempotency-Key`), `GET /api/orders/**`, `POST /api/orders/{id}/cancel` | Authenticated + BOLA ownership |
| **Payments & Webhooks** | `POST /api/payments/create-intent`, `POST /api/payments/verify` (`Idempotency-Key`), `POST /api/payments/webhook` | Authenticated (`intent`/`verify`), `X-Razorpay-Signature` HMAC (`webhook`) |
| **Reviews** | `GET /api/products/{id}/reviews`, `POST /api/products/{id}/reviews` | Public (`GET`), Authenticated non-owner (`POST`) |
| **Seller Portal** | `GET /api/seller/dashboard`, `GET/POST/PUT/DELETE /api/seller/products/**`, `POST /api/seller/upload`, `GET /api/orders/seller`, `PUT /api/orders/sub-orders/{id}/status` | `ROLE_SELLER` / `ROLE_ADMIN` + ownership check |
| **Admin Portal** | `GET /api/admin/dashboard`, `GET /api/admin/reports/jdbc-sales-summary`, `GET/PUT /api/admin/users/**`, `GET /api/admin/audit-logs`, `GET/PUT /api/admin/inventory/**`, `GET/PUT/DELETE /api/admin/catalog/**`, `GET/POST/PUT/DELETE /api/admin/deals/**` | `ROLE_ADMIN` only |

---

## 📊 Compliance & Quality Matrix

| Pillar | Deliverables & Verification Evidence | Result |
|---|---|---|
| **Phase 1: Security Hardening** | Externalized all secrets to env vars, added `JwtProperties`/`PaymentProperties` fail-fast entropy & prod checks, `RateLimitingFilter`, security headers, magic-byte upload checks, BOLA `403` enforcement, and `prod` `.denyAll()` lockdowns. | **PASS** |
| **Phase 2: Build Tooling & Cleanup** | Replaced vendored Maven with official Maven Wrapper 3.3.4 (Maven 3.9.16), standardized layout, added Maven Enforcer + Checkstyle (`failsOnError=true`) + Failsafe + JaCoCo `0.8.16`, cleaned unused assets and `HELP.md`. | **PASS** |
| **Phase 3: Modularity & DB Integrity** | Split `OrderService` into `OrderPricingService`, `OrderFulfillmentService`, `OrderMapper`; extracted `ProductMapper` & `AnalyticsService`; enforced `FetchType.LAZY` + `@EntityGraph`, `open-in-view=false`, Flyway `V1`–`V4`, SLF4J/Logback (`logback-spring.xml`), and Javadocs. | **PASS** |
| **Phase 4: Automated Testing** | **18 backend test classes (137 JUnit 5 tests)** covering checkout, payment HMAC/webhooks/idempotency, inventory & flash-deal `@Version` concurrency, all 15 controllers, RBAC `401`/`403`, `404`/`405` error handling, `prod` profile lockdown, JDBC analytics, and `CacheErrorHandler`. | **137/137 PASS** |
| **Phase 5: CI/CD, Coverage & UI/UX** | Configured `.github/workflows/ci.yml`, JaCoCo coverage (`target/site/jacoco/index.html`), OxLint (`0` errors/warnings), 6 frontend `.mjs` suites, responsive Tailwind v4 tokens, and `e2e/run-e2e.mjs`. | **PASS** |
| **Phase 6: Documentation** | Synchronized `README.md`, `docs/ARCHITECTURE.md` (18-entity ER diagram), `CONTRIBUTING.md`, `frontend/README.md`, and `.env.example`. | **PASS** |

---

## 🖼 UI/UX Screenshots

| Desktop Storefront (`1280px+`) | Responsive Mobile (`375px`) |
|---|---|
| ![Desktop Storefront](docs/screenshots/desktop-home.png) | ![Mobile Responsive](docs/screenshots/mobile-responsive.png) |

| Checkout & GST Breakdown | Admin Central Administration & JDBC Analytics |
|---|---|
| ![Checkout Payment](docs/screenshots/checkout-payment.png) | ![Admin Seller Dashboard](docs/screenshots/admin-seller-dashboard.png) |

---

## 👥 Team Members & Contributions

| Team Member | Role | Primary Responsibilities & Contributions |
|---|---|---|
| **Sahil Gaur** | Lead / Full-Stack Architect | Spring Boot 3 modular backend (`OrderService`, `OrderPricingService`, `OrderFulfillmentService`), optimistic locking (`@Version`), Spring Security 6 & JWT hardening, rate limiting, and GitHub Actions CI/CD pipeline (`.github/workflows/ci.yml`). |
| **Shani** | Backend & Database Engineer | 18 normalized JPA entities (`User`, `Product`, `Order`, `SubOrder`, `FlashDeal`), Flyway migrations (`V1`–`V4`), PostgreSQL/H2 schema constraints & indexes, `SalesAnalyticsJdbcDao`, and Razorpay HMAC/webhook idempotency workflows. |
| **Suman Kumar** | Frontend & UI/UX Engineer | React 19 + Vite 8 + Tailwind CSS v4 storefront (`HomePage`, `CatalogPage`, `ProductDetailPage`, `CartPage`, `CheckoutPage`, `SellerPortalPage`, `AdminDashboardPage`), API client (`frontend/src/api/client.js`), accessible modals/focus traps, and Vite proxy setup. |
| **Sunny Kumar** | QA, Testing & Documentation Engineer | 18 JUnit 5 backend integration/security test suites (137 tests), JaCoCo & Checkstyle quality gates, frontend `oxlint`/Node unit test suites, 4-tier E2E suite (`e2e/`), `README.md`, `docs/ARCHITECTURE.md`, and `CONTRIBUTING.md`. |

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
