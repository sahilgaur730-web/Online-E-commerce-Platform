-- =============================================================================
-- ShopCart PostgreSQL Integrity Constraints & Supabase Row-Level Security (RLS)
-- =============================================================================
-- Target tables (14):
--   users, addresses, categories, products, product_images, product_variants,
--   carts, cart_items, wishlist_items, coupons, orders, order_items, payments,
--   reviews
--
-- Security guarantees:
--   1. Idempotent CHECK constraints enforcing non-negative stock & integer paise.
--   2. Non-exposed `private` schema with SECURITY DEFINER helpers pinned to
--      `SET search_path = ''`, explicit `(select auth.uid())` checks, and
--      EXECUTE revoked from PUBLIC and anon.
--   3. RLS enabled on all 14 tables in `public`.
--   4. Zero usage of deprecated `auth.role()` or unsafe `user_metadata`.
--   5. `(select auth.uid())` initPlan caching across all ownership policies.
--   6. Explicit `USING` + `WITH CHECK` on every UPDATE policy, including
--      `users.role` self-escalation protection.
--   7. Guest carts (`user_id IS NULL`) inaccessible via Data API (`anon` /
--      `authenticated`); managed strictly server-side via Prisma + HttpOnly cookie.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Idempotent Database CHECK Constraints
-- -----------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_product_variants_stock_nonnegative'
      AND conrelid = 'public.product_variants'::regclass
  ) THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT chk_product_variants_stock_nonnegative
      CHECK (stock_quantity >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_product_variants_price_nonnegative'
      AND conrelid = 'public.product_variants'::regclass
  ) THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT chk_product_variants_price_nonnegative
      CHECK (price_in_paise >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_product_variants_compare_at_valid'
      AND conrelid = 'public.product_variants'::regclass
  ) THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT chk_product_variants_compare_at_valid
      CHECK (
        compare_at_price_in_paise IS NULL
        OR compare_at_price_in_paise >= price_in_paise
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_carts_owner_present'
      AND conrelid = 'public.carts'::regclass
  ) THEN
    ALTER TABLE public.carts
      ADD CONSTRAINT chk_carts_owner_present
      CHECK (user_id IS NOT NULL OR session_token IS NOT NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_cart_items_quantity_positive'
      AND conrelid = 'public.cart_items'::regclass
  ) THEN
    ALTER TABLE public.cart_items
      ADD CONSTRAINT chk_cart_items_quantity_positive
      CHECK (quantity > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_coupons_discount_positive'
      AND conrelid = 'public.coupons'::regclass
  ) THEN
    ALTER TABLE public.coupons
      ADD CONSTRAINT chk_coupons_discount_positive
      CHECK (discount_value > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_coupons_percentage_bound'
      AND conrelid = 'public.coupons'::regclass
  ) THEN
    ALTER TABLE public.coupons
      ADD CONSTRAINT chk_coupons_percentage_bound
      CHECK (
        discount_type <> 'PERCENTAGE'::public.discount_type
        OR discount_value <= 100
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_coupons_min_order_nonnegative'
      AND conrelid = 'public.coupons'::regclass
  ) THEN
    ALTER TABLE public.coupons
      ADD CONSTRAINT chk_coupons_min_order_nonnegative
      CHECK (min_order_in_paise >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_coupons_used_count_nonnegative'
      AND conrelid = 'public.coupons'::regclass
  ) THEN
    ALTER TABLE public.coupons
      ADD CONSTRAINT chk_coupons_used_count_nonnegative
      CHECK (used_count >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_coupons_max_uses_valid'
      AND conrelid = 'public.coupons'::regclass
  ) THEN
    ALTER TABLE public.coupons
      ADD CONSTRAINT chk_coupons_max_uses_valid
      CHECK (max_uses IS NULL OR (max_uses > 0 AND used_count <= max_uses));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_orders_amounts_nonnegative'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT chk_orders_amounts_nonnegative
      CHECK (
        subtotal_in_paise >= 0
        AND discount_in_paise >= 0
        AND shipping_in_paise >= 0
        AND total_in_paise >= 0
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_orders_discount_lte_subtotal'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT chk_orders_discount_lte_subtotal
      CHECK (discount_in_paise <= subtotal_in_paise);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_order_items_quantity_positive'
      AND conrelid = 'public.order_items'::regclass
  ) THEN
    ALTER TABLE public.order_items
      ADD CONSTRAINT chk_order_items_quantity_positive
      CHECK (quantity > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_order_items_unit_price_nonnegative'
      AND conrelid = 'public.order_items'::regclass
  ) THEN
    ALTER TABLE public.order_items
      ADD CONSTRAINT chk_order_items_unit_price_nonnegative
      CHECK (unit_price_in_paise >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_payments_amount_nonnegative'
      AND conrelid = 'public.payments'::regclass
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT chk_payments_amount_nonnegative
      CHECK (amount_in_paise >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_reviews_rating_range'
      AND conrelid = 'public.reviews'::regclass
  ) THEN
    ALTER TABLE public.reviews
      ADD CONSTRAINT chk_reviews_rating_range
      CHECK (rating >= 1 AND rating <= 5);
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 2. Private Security Helper Schema & Functions
-- -----------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS private;

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = (SELECT auth.uid())
        AND u.role = 'ADMIN'::public.user_role
    );
$$;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;

CREATE OR REPLACE FUNCTION private.is_customer_role_unchanged(
  target_user_id uuid,
  new_role public.user_role
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND target_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = (SELECT auth.uid())
        AND u.role = new_role
    );
$$;

REVOKE ALL ON FUNCTION private.is_customer_role_unchanged(uuid, public.user_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_customer_role_unchanged(uuid, public.user_role) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Enable Row-Level Security on All 14 Public Tables
-- -----------------------------------------------------------------------------

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wishlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 4. Table Policies
-- -----------------------------------------------------------------------------

-- 4.1 public.users
DROP POLICY IF EXISTS "users_select_own_or_admin" ON public.users;
CREATE POLICY "users_select_own_or_admin"
  ON public.users
  FOR SELECT
  TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "users_insert_self_customer_or_admin" ON public.users;
CREATE POLICY "users_insert_self_customer_or_admin"
  ON public.users
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      id = (SELECT auth.uid())
      AND role = 'CUSTOMER'::public.user_role
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "users_update_own_no_role_escalation_or_admin" ON public.users;
CREATE POLICY "users_update_own_no_role_escalation_or_admin"
  ON public.users
  FOR UPDATE
  TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  )
  WITH CHECK (
    (SELECT private.is_admin())
    OR (
      id = (SELECT auth.uid())
      AND private.is_customer_role_unchanged(id, role)
    )
  );

DROP POLICY IF EXISTS "users_delete_admin_only" ON public.users;
CREATE POLICY "users_delete_admin_only"
  ON public.users
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.2 public.addresses
DROP POLICY IF EXISTS "addresses_select_own_or_admin" ON public.addresses;
CREATE POLICY "addresses_select_own_or_admin"
  ON public.addresses
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "addresses_insert_own_or_admin" ON public.addresses;
CREATE POLICY "addresses_insert_own_or_admin"
  ON public.addresses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "addresses_update_own_or_admin" ON public.addresses;
CREATE POLICY "addresses_update_own_or_admin"
  ON public.addresses
  FOR UPDATE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "addresses_delete_own_or_admin" ON public.addresses;
CREATE POLICY "addresses_delete_own_or_admin"
  ON public.addresses
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

-- 4.3 public.categories (public read, admin write)
DROP POLICY IF EXISTS "categories_select_public" ON public.categories;
CREATE POLICY "categories_select_public"
  ON public.categories
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "categories_insert_admin_only" ON public.categories;
CREATE POLICY "categories_insert_admin_only"
  ON public.categories
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "categories_update_admin_only" ON public.categories;
CREATE POLICY "categories_update_admin_only"
  ON public.categories
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "categories_delete_admin_only" ON public.categories;
CREATE POLICY "categories_delete_admin_only"
  ON public.categories
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.4 public.products (public read active, admin full)
DROP POLICY IF EXISTS "products_select_active_anon" ON public.products;
CREATE POLICY "products_select_active_anon"
  ON public.products
  FOR SELECT
  TO anon
  USING (is_active = true);

DROP POLICY IF EXISTS "products_select_active_or_admin" ON public.products;
CREATE POLICY "products_select_active_or_admin"
  ON public.products
  FOR SELECT
  TO authenticated
  USING (
    is_active = true
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "products_insert_admin_only" ON public.products;
CREATE POLICY "products_insert_admin_only"
  ON public.products
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "products_update_admin_only" ON public.products;
CREATE POLICY "products_update_admin_only"
  ON public.products
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "products_delete_admin_only" ON public.products;
CREATE POLICY "products_delete_admin_only"
  ON public.products
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.5 public.product_images
DROP POLICY IF EXISTS "product_images_select_active_anon" ON public.product_images;
CREATE POLICY "product_images_select_active_anon"
  ON public.product_images
  FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.is_active = true
    )
  );

DROP POLICY IF EXISTS "product_images_select_active_or_admin" ON public.product_images;
CREATE POLICY "product_images_select_active_or_admin"
  ON public.product_images
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.is_active = true
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "product_images_insert_admin_only" ON public.product_images;
CREATE POLICY "product_images_insert_admin_only"
  ON public.product_images
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "product_images_update_admin_only" ON public.product_images;
CREATE POLICY "product_images_update_admin_only"
  ON public.product_images
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "product_images_delete_admin_only" ON public.product_images;
CREATE POLICY "product_images_delete_admin_only"
  ON public.product_images
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.6 public.product_variants
DROP POLICY IF EXISTS "product_variants_select_active_anon" ON public.product_variants;
CREATE POLICY "product_variants_select_active_anon"
  ON public.product_variants
  FOR SELECT
  TO anon
  USING (
    is_active = true
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.is_active = true
    )
  );

DROP POLICY IF EXISTS "product_variants_select_active_or_admin" ON public.product_variants;
CREATE POLICY "product_variants_select_active_or_admin"
  ON public.product_variants
  FOR SELECT
  TO authenticated
  USING (
    (
      is_active = true
      AND EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.id = product_id AND p.is_active = true
      )
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "product_variants_insert_admin_only" ON public.product_variants;
CREATE POLICY "product_variants_insert_admin_only"
  ON public.product_variants
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "product_variants_update_admin_only" ON public.product_variants;
CREATE POLICY "product_variants_update_admin_only"
  ON public.product_variants
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "product_variants_delete_admin_only" ON public.product_variants;
CREATE POLICY "product_variants_delete_admin_only"
  ON public.product_variants
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.7 public.carts (authenticated own cart or admin; guest carts blocked from Data API)
DROP POLICY IF EXISTS "carts_select_own_or_admin" ON public.carts;
CREATE POLICY "carts_select_own_or_admin"
  ON public.carts
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "carts_insert_own_or_admin" ON public.carts;
CREATE POLICY "carts_insert_own_or_admin"
  ON public.carts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      user_id = (SELECT auth.uid())
      AND session_token IS NULL
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "carts_update_own_or_admin" ON public.carts;
CREATE POLICY "carts_update_own_or_admin"
  ON public.carts
  FOR UPDATE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "carts_delete_own_or_admin" ON public.carts;
CREATE POLICY "carts_delete_own_or_admin"
  ON public.carts
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

-- 4.8 public.cart_items
DROP POLICY IF EXISTS "cart_items_select_own_or_admin" ON public.cart_items;
CREATE POLICY "cart_items_select_own_or_admin"
  ON public.cart_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "cart_items_insert_own_or_admin" ON public.cart_items;
CREATE POLICY "cart_items_insert_own_or_admin"
  ON public.cart_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "cart_items_update_own_or_admin" ON public.cart_items;
CREATE POLICY "cart_items_update_own_or_admin"
  ON public.cart_items
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_admin())
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "cart_items_delete_own_or_admin" ON public.cart_items;
CREATE POLICY "cart_items_delete_own_or_admin"
  ON public.cart_items
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_admin())
  );

-- 4.9 public.wishlist_items
DROP POLICY IF EXISTS "wishlist_items_select_own_or_admin" ON public.wishlist_items;
CREATE POLICY "wishlist_items_select_own_or_admin"
  ON public.wishlist_items
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "wishlist_items_insert_own_or_admin" ON public.wishlist_items;
CREATE POLICY "wishlist_items_insert_own_or_admin"
  ON public.wishlist_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "wishlist_items_update_own_or_admin" ON public.wishlist_items;
CREATE POLICY "wishlist_items_update_own_or_admin"
  ON public.wishlist_items
  FOR UPDATE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "wishlist_items_delete_own_or_admin" ON public.wishlist_items;
CREATE POLICY "wishlist_items_delete_own_or_admin"
  ON public.wishlist_items
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

-- 4.10 public.coupons (admin-only via Data API; customer redemption runs server-side in checkoutOrder)
DROP POLICY IF EXISTS "coupons_select_admin_only" ON public.coupons;
CREATE POLICY "coupons_select_admin_only"
  ON public.coupons
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "coupons_insert_admin_only" ON public.coupons;
CREATE POLICY "coupons_insert_admin_only"
  ON public.coupons
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "coupons_update_admin_only" ON public.coupons;
CREATE POLICY "coupons_update_admin_only"
  ON public.coupons
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "coupons_delete_admin_only" ON public.coupons;
CREATE POLICY "coupons_delete_admin_only"
  ON public.coupons
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.11 public.orders (customers read/create own PENDING orders; admin manages all)
DROP POLICY IF EXISTS "orders_select_own_or_admin" ON public.orders;
CREATE POLICY "orders_select_own_or_admin"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "orders_insert_own_pending_or_admin" ON public.orders;
CREATE POLICY "orders_insert_own_pending_or_admin"
  ON public.orders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      user_id = (SELECT auth.uid())
      AND status = 'PENDING'::public.order_status
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "orders_update_admin_only" ON public.orders;
CREATE POLICY "orders_update_admin_only"
  ON public.orders
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "orders_delete_admin_only" ON public.orders;
CREATE POLICY "orders_delete_admin_only"
  ON public.orders
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.12 public.order_items (customers read own via orders; admin manages)
DROP POLICY IF EXISTS "order_items_select_own_or_admin" ON public.order_items;
CREATE POLICY "order_items_select_own_or_admin"
  ON public.order_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id AND o.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "order_items_insert_admin_only" ON public.order_items;
CREATE POLICY "order_items_insert_admin_only"
  ON public.order_items
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "order_items_update_admin_only" ON public.order_items;
CREATE POLICY "order_items_update_admin_only"
  ON public.order_items
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "order_items_delete_admin_only" ON public.order_items;
CREATE POLICY "order_items_delete_admin_only"
  ON public.order_items
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.13 public.payments (customers read own via orders; admin manages)
DROP POLICY IF EXISTS "payments_select_own_or_admin" ON public.payments;
CREATE POLICY "payments_select_own_or_admin"
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id AND o.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "payments_insert_admin_only" ON public.payments;
CREATE POLICY "payments_insert_admin_only"
  ON public.payments
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "payments_update_admin_only" ON public.payments;
CREATE POLICY "payments_update_admin_only"
  ON public.payments
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "payments_delete_admin_only" ON public.payments;
CREATE POLICY "payments_delete_admin_only"
  ON public.payments
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 4.14 public.reviews (public read; authenticated write/edit/delete own or admin)
DROP POLICY IF EXISTS "reviews_select_public" ON public.reviews;
CREATE POLICY "reviews_select_public"
  ON public.reviews
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "reviews_insert_own_or_admin" ON public.reviews;
CREATE POLICY "reviews_insert_own_or_admin"
  ON public.reviews
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "reviews_update_own_or_admin" ON public.reviews;
CREATE POLICY "reviews_update_own_or_admin"
  ON public.reviews
  FOR UPDATE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS "reviews_delete_own_or_admin" ON public.reviews;
CREATE POLICY "reviews_delete_own_or_admin"
  ON public.reviews
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_admin())
  );
