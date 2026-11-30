import test from "node:test";
import assert from "node:assert/strict";
import {
  DiscountType,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  UserRole,
} from "../../prisma";
import {
  ConflictError,
  DbTransactionClient,
  DbWithTransaction,
  EmptyCartError,
  ForbiddenError,
  InsufficientStockError,
  InvalidCouponError,
  InvalidOrderTransitionError,
  NotFoundError,
  ValidationError,
  addToCart,
  checkoutOrder,
  clearCart,
  computeCouponDiscountInPaise,
  computeOrderTotals,
  computeShippingInPaise,
  getCart,
  getOrderByNumber,
  getProductBySlug,
  listProducts,
  mergeGuestCart,
  removeCartItem,
  updateCartItemQuantity,
  updateCategory,
  updateOrderStatus,
  upsertProductVariant,
} from "../index";

const UUID = {
  user1: "11111111-1111-4111-8111-111111111111",
  user2: "22222222-2222-4222-8222-222222222222",
  addr1: "33333333-3333-4333-8333-333333333331",
  addr2: "33333333-3333-4333-8333-333333333332",
  catRoot: "44444444-4444-4444-8444-444444444441",
  catChild: "44444444-4444-4444-8444-444444444442",
  catOther: "44444444-4444-4444-8444-444444444443",
  prod1: "55555555-5555-4555-8555-555555555551",
  prod2: "55555555-5555-4555-8555-555555555552",
  prod3: "55555555-5555-4555-8555-555555555553",
  varA: "66666666-6666-4666-8666-666666666661",
  varB: "66666666-6666-4666-8666-666666666662",
  varC: "66666666-6666-4666-8666-666666666663",
  cart1: "77777777-7777-4777-8777-777777777771",
  cartGuest: "77777777-7777-4777-8777-777777777772",
  couponWelcome: "88888888-8888-4888-8888-888888888881",
  couponFlat: "88888888-8888-4888-8888-888888888882",
  couponLimited: "88888888-8888-4888-8888-888888888883",
} as const;

interface StoreState {
  categories: Array<{
    id: string;
    name: string;
    slug: string;
    description: string | null;
    imageUrl: string | null;
    parentId: string | null;
  }>;
  products: Array<{
    id: string;
    name: string;
    slug: string;
    description: string;
    categoryId: string;
    brand: string | null;
    isFeatured: boolean;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }>;
  images: Array<{
    id: string;
    productId: string;
    url: string;
    altText: string | null;
    sortOrder: number;
  }>;
  variants: Array<{
    id: string;
    productId: string;
    sku: string;
    size: string | null;
    color: string | null;
    priceInPaise: number;
    compareAtPriceInPaise: number | null;
    stockQuantity: number;
    isActive: boolean;
  }>;
  addresses: Array<{
    id: string;
    userId: string;
    fullName: string;
    phone: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    isDefault: boolean;
  }>;
  carts: Array<{
    id: string;
    userId: string | null;
    sessionToken: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  cartItems: Array<{
    id: string;
    cartId: string;
    variantId: string;
    quantity: number;
  }>;
  coupons: Array<{
    id: string;
    code: string;
    discountType: DiscountType;
    discountValue: number;
    minOrderInPaise: number;
    maxUses: number | null;
    usedCount: number;
    expiresAt: Date | null;
    isActive: boolean;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    userId: string;
    addressSnapshot: Record<string, unknown>;
    subtotalInPaise: number;
    discountInPaise: number;
    shippingInPaise: number;
    totalInPaise: number;
    couponId: string | null;
    status: OrderStatus;
    createdAt: Date;
    updatedAt: Date;
  }>;
  orderItems: Array<{
    id: string;
    orderId: string;
    variantId: string;
    productNameSnapshot: string;
    variantLabelSnapshot: string;
    unitPriceInPaise: number;
    quantity: number;
  }>;
  payments: Array<{
    id: string;
    orderId: string;
    provider: PaymentProvider;
    providerOrderId: string | null;
    providerPaymentId: string | null;
    amountInPaise: number;
    status: PaymentStatus;
    createdAt: Date;
  }>;
  reviews: Array<{
    id: string;
    userId: string;
    productId: string;
    rating: number;
    comment: string | null;
    isVerifiedPurchase: boolean;
    createdAt: Date;
  }>;
}

function createInitialState(): StoreState {
  const now = new Date("2026-11-28T10:00:00.000Z");
  return {
    categories: [
      {
        id: UUID.catRoot,
        name: "Electronics",
        slug: "electronics",
        description: "Electronics",
        imageUrl: null,
        parentId: null,
      },
      {
        id: UUID.catChild,
        name: "Audio",
        slug: "audio",
        description: "Audio gear",
        imageUrl: null,
        parentId: UUID.catRoot,
      },
      {
        id: UUID.catOther,
        name: "Home",
        slug: "home",
        description: "Home living",
        imageUrl: null,
        parentId: null,
      },
    ],
    products: [
      {
        id: UUID.prod1,
        name: "Mechanical Keyboard",
        slug: "mechanical-keyboard",
        description: "Gasket mount keyboard",
        categoryId: UUID.catRoot,
        brand: "KeyCraft",
        isFeatured: true,
        isActive: true,
        createdAt: new Date("2026-11-20T00:00:00.000Z"),
        updatedAt: now,
      },
      {
        id: UUID.prod2,
        name: "ANC Headphones",
        slug: "anc-headphones",
        description: "Noise cancelling headphones",
        categoryId: UUID.catChild,
        brand: "SoundVibe",
        isFeatured: false,
        isActive: true,
        createdAt: new Date("2026-11-25T00:00:00.000Z"),
        updatedAt: now,
      },
      {
        id: UUID.prod3,
        name: "Ceramic Pour Over",
        slug: "ceramic-pour-over",
        description: "Stoneware coffee set",
        categoryId: UUID.catOther,
        brand: "Mitti",
        isFeatured: false,
        isActive: true,
        createdAt: new Date("2026-11-26T00:00:00.000Z"),
        updatedAt: now,
      },
    ],
    images: [
      {
        id: "99999999-9999-4999-8999-999999999991",
        productId: UUID.prod1,
        url: "https://cdn.shopcart.example/kb.jpg",
        altText: "Keyboard",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        id: UUID.varA,
        productId: UUID.prod1,
        sku: "KB-001",
        size: "75%",
        color: "Black",
        priceInPaise: 50000,
        compareAtPriceInPaise: 60000,
        stockQuantity: 5,
        isActive: true,
      },
      {
        id: UUID.varB,
        productId: UUID.prod2,
        sku: "HP-001",
        size: "Over-Ear",
        color: "Sand",
        priceInPaise: 80000,
        compareAtPriceInPaise: null,
        stockQuantity: 2,
        isActive: true,
      },
      {
        id: UUID.varC,
        productId: UUID.prod3,
        sku: "CP-001",
        size: "450ml",
        color: "Terracotta",
        priceInPaise: 30000,
        compareAtPriceInPaise: 35000,
        stockQuantity: 10,
        isActive: true,
      },
    ],
    addresses: [
      {
        id: UUID.addr1,
        userId: UUID.user1,
        fullName: "Aarav Sharma",
        phone: "+919811112222",
        line1: "42 Indiranagar",
        line2: null,
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560038",
        country: "IN",
        isDefault: true,
      },
      {
        id: UUID.addr2,
        userId: UUID.user2,
        fullName: "Priya Nair",
        phone: "+919822223333",
        line1: "18 Marine Drive",
        line2: null,
        city: "Kochi",
        state: "Kerala",
        postalCode: "682031",
        country: "IN",
        isDefault: true,
      },
    ],
    carts: [],
    cartItems: [],
    coupons: [
      {
        id: UUID.couponWelcome,
        code: "WELCOME10",
        discountType: DiscountType.PERCENTAGE,
        discountValue: 10,
        minOrderInPaise: 50000,
        maxUses: 100,
        usedCount: 0,
        expiresAt: new Date("2028-01-01T00:00:00.000Z"),
        isActive: true,
      },
      {
        id: UUID.couponFlat,
        code: "FLAT200",
        discountType: DiscountType.FIXED,
        discountValue: 20000,
        minOrderInPaise: 99900,
        maxUses: 50,
        usedCount: 0,
        expiresAt: null,
        isActive: true,
      },
      {
        id: UUID.couponLimited,
        code: "LASTONE",
        discountType: DiscountType.FIXED,
        discountValue: 10000,
        minOrderInPaise: 0,
        maxUses: 1,
        usedCount: 0,
        expiresAt: null,
        isActive: true,
      },
    ],
    orders: [],
    orderItems: [],
    payments: [],
    reviews: [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
        userId: UUID.user1,
        productId: UUID.prod1,
        rating: 5,
        comment: "Great switches",
        isVerifiedPurchase: true,
        createdAt: now,
      },
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
        userId: UUID.user2,
        productId: UUID.prod1,
        rating: 4,
        comment: "Solid build",
        isVerifiedPurchase: true,
        createdAt: now,
      },
    ],
  };
}

function cloneState(state: StoreState): StoreState {
  return structuredClone(state);
}

function createMockDb(initialState: StoreState = createInitialState()) {
  let state = initialState;
  let seq = 0;
  const nextUuid = () => {
    seq += 1;
    return `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
  };

  const stockUpdateLog: string[] = [];
  let simulateConcurrentCouponExhaustion = false;
  let simulateConcurrentOrderStatusChange = false;

  const hydrateCart = (cart: StoreState["carts"][number]) => ({
    ...cart,
    items: state.cartItems
      .filter((ci) => ci.cartId === cart.id)
      .sort((a, b) => a.variantId.localeCompare(b.variantId))
      .map((ci) => {
        const variant = state.variants.find((v) => v.id === ci.variantId)!;
        const product = state.products.find((p) => p.id === variant.productId)!;
        const images = state.images
          .filter((img) => img.productId === product.id)
          .sort((a, b) => a.sortOrder - b.sortOrder);
        return {
          ...ci,
          variant: {
            ...variant,
            product: {
              id: product.id,
              name: product.name,
              slug: product.slug,
              isActive: product.isActive,
              images,
            },
          },
        };
      }),
  });

  const hydrateProduct = (
    product: StoreState["products"][number],
    variantWhere?: {
      isActive?: boolean;
      priceInPaise?: { gte?: number; lte?: number };
    },
  ) => {
    const category = state.categories.find((c) => c.id === product.categoryId)!;
    const images = state.images
      .filter((img) => img.productId === product.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const variants = state.variants
      .filter((v) => {
        if (v.productId !== product.id) return false;
        if (
          typeof variantWhere?.isActive === "boolean" &&
          v.isActive !== variantWhere.isActive
        ) {
          return false;
        }
        if (
          variantWhere?.priceInPaise?.gte !== undefined &&
          v.priceInPaise < variantWhere.priceInPaise.gte
        ) {
          return false;
        }
        if (
          variantWhere?.priceInPaise?.lte !== undefined &&
          v.priceInPaise > variantWhere.priceInPaise.lte
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.priceInPaise - b.priceInPaise);
    return {
      ...product,
      category: { id: category.id, name: category.name, slug: category.slug },
      images,
      variants,
    };
  };

  const filterProducts = (where: Record<string, unknown> = {}) => {
    return state.products.filter((p) => {
      if (typeof where.isActive === "boolean" && p.isActive !== where.isActive) {
        return false;
      }
      if (typeof where.isFeatured === "boolean" && p.isFeatured !== where.isFeatured) {
        return false;
      }
      const catFilter = where.categoryId as { in?: string[] } | undefined;
      if (catFilter?.in && !catFilter.in.includes(p.categoryId)) {
        return false;
      }
      const varSome = (where.variants as { some?: { isActive?: boolean; priceInPaise?: { gte?: number; lte?: number } } } | undefined)?.some;
      if (varSome) {
        const matches = state.variants.some((v) => {
          if (v.productId !== p.id) return false;
          if (typeof varSome.isActive === "boolean" && v.isActive !== varSome.isActive) return false;
          if (varSome.priceInPaise?.gte !== undefined && v.priceInPaise < varSome.priceInPaise.gte) return false;
          if (varSome.priceInPaise?.lte !== undefined && v.priceInPaise > varSome.priceInPaise.lte) return false;
          return true;
        });
        if (!matches) return false;
      }
      const orClauses = where.OR as Array<Record<string, { contains?: string }>> | undefined;
      if (orClauses) {
        const needle = (orClauses[0]?.name?.contains ?? "").toLowerCase();
        const inName = p.name.toLowerCase().includes(needle);
        const inBrand = (p.brand ?? "").toLowerCase().includes(needle);
        const inDesc = p.description.toLowerCase().includes(needle);
        const inSku = state.variants.some(
          (v) => v.productId === p.id && v.sku.toLowerCase().includes(needle),
        );
        if (!inName && !inBrand && !inDesc && !inSku) return false;
      }
      return true;
    });
  };

  const client = {
    user: {},
    wishlistItem: {},
    address: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.addresses.find((a) => a.id === where.id) ?? null,
    },
    category: {
      findFirst: async ({ where }: { where: { id?: string; slug?: string } }) =>
        state.categories.find((c) =>
          where.id ? c.id === where.id : c.slug === where.slug,
        ) ?? null,
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) =>
        state.categories.find((c) =>
          where.id ? c.id === where.id : c.slug === where.slug,
        ) ?? null,
      findMany: async ({ where }: { where?: { parentId?: string | null } } = {}) => {
        const rows = state.categories.filter((c) =>
          where?.parentId !== undefined ? c.parentId === where.parentId : true,
        );
        return rows.map((c) => ({
          ...c,
          _count: {
            products: state.products.filter(
              (p) => p.categoryId === c.id && p.isActive,
            ).length,
          },
        }));
      },
      create: async ({ data }: { data: Omit<StoreState["categories"][number], "id"> }) => {
        const created = { id: nextUuid(), ...data };
        state.categories.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoreState["categories"][number]>;
      }) => {
        const idx = state.categories.findIndex((c) => c.id === where.id);
        const existing = state.categories[idx]!;
        const updated = { ...existing, ...data };
        state.categories[idx] = updated;
        return updated;
      },
    },
    product: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        filterProducts(where).length,
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; slug?: string };
        include?: {
          variants?: {
            where?: {
              isActive?: boolean;
              priceInPaise?: { gte?: number; lte?: number };
            };
          };
        };
      }) => {
        const found = state.products.find((p) =>
          where.id ? p.id === where.id : p.slug === where.slug,
        );
        if (!found) return null;
        return hydrateProduct(found, include?.variants?.where);
      },
      findMany: async ({
        where,
        orderBy,
        skip = 0,
        take,
        include,
      }: {
        where?: Record<string, unknown>;
        orderBy?: Array<Record<string, "asc" | "desc">>;
        skip?: number;
        take?: number;
        include?: {
          variants?: {
            where?: {
              isActive?: boolean;
              priceInPaise?: { gte?: number; lte?: number };
            };
          };
        };
      } = {}) => {
        let rows = filterProducts(where);
        const idIn = (where?.id as { in?: string[] } | undefined)?.in;
        if (idIn) {
          rows = rows.filter((p) => idIn.includes(p.id));
        }
        if (orderBy && orderBy.length > 0) {
          rows = [...rows].sort((a, b) => {
            for (const rule of orderBy) {
              if (rule.isFeatured) {
                const cmp = Number(b.isFeatured) - Number(a.isFeatured);
                if (cmp !== 0) return rule.isFeatured === "desc" ? cmp : -cmp;
              }
              if (rule.createdAt) {
                const cmp = a.createdAt.getTime() - b.createdAt.getTime();
                if (cmp !== 0) return rule.createdAt === "asc" ? cmp : -cmp;
              }
            }
            return 0;
          });
        }
        const sliced = take !== undefined ? rows.slice(skip, skip + take) : rows.slice(skip);
        return sliced.map((p) => hydrateProduct(p, include?.variants?.where));
      },
    },
    productImage: {},
    productVariant: {
      findUnique: async ({ where }: { where: { id?: string; sku?: string } }) => {
        const found = state.variants.find((v) =>
          where.id ? v.id === where.id : v.sku === where.sku,
        );
        if (!found) return null;
        const product = state.products.find((p) => p.id === found.productId)!;
        return {
          ...found,
          product: { id: product.id, isActive: product.isActive },
        };
      },
      groupBy: async ({
        where,
        orderBy,
      }: {
        where: {
          productId?: { in?: string[] };
          isActive?: boolean;
          priceInPaise?: { gte?: number; lte?: number };
        };
        orderBy: { _min: { priceInPaise: "asc" | "desc" } };
      }) => {
        const minByProduct = new Map<string, number>();
        for (const v of state.variants) {
          if (where.productId?.in && !where.productId.in.includes(v.productId)) continue;
          if (typeof where.isActive === "boolean" && v.isActive !== where.isActive) continue;
          if (where.priceInPaise?.gte !== undefined && v.priceInPaise < where.priceInPaise.gte) continue;
          if (where.priceInPaise?.lte !== undefined && v.priceInPaise > where.priceInPaise.lte) continue;
          const prev = minByProduct.get(v.productId);
          if (prev === undefined || v.priceInPaise < prev) {
            minByProduct.set(v.productId, v.priceInPaise);
          }
        }
        const entries = Array.from(minByProduct.entries()).map(([productId, min]) => ({
          productId,
          _min: { priceInPaise: min },
        }));
        entries.sort((a, b) =>
          orderBy._min.priceInPaise === "asc"
            ? a._min.priceInPaise - b._min.priceInPaise
            : b._min.priceInPaise - a._min.priceInPaise,
        );
        return entries;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id: string;
          isActive?: boolean;
          stockQuantity?: { gte?: number };
        };
        data: { stockQuantity: { decrement?: number; increment?: number } };
      }) => {
        stockUpdateLog.push(where.id);
        let count = 0;
        for (const v of state.variants) {
          if (v.id !== where.id) continue;
          if (typeof where.isActive === "boolean" && v.isActive !== where.isActive) continue;
          if (
            where.stockQuantity?.gte !== undefined &&
            v.stockQuantity < where.stockQuantity.gte
          ) {
            continue;
          }
          if (data.stockQuantity.decrement !== undefined) {
            v.stockQuantity -= data.stockQuantity.decrement;
          }
          if (data.stockQuantity.increment !== undefined) {
            v.stockQuantity += data.stockQuantity.increment;
          }
          count += 1;
        }
        return { count };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: {
          stockQuantity?: number | { increment?: number };
          isActive?: boolean;
        };
      }) => {
        const v = state.variants.find((item) => item.id === where.id)!;
        if (typeof data.stockQuantity === "number") {
          v.stockQuantity = data.stockQuantity;
        } else if (data.stockQuantity?.increment !== undefined) {
          v.stockQuantity += data.stockQuantity.increment;
        }
        if (data.isActive !== undefined) {
          v.isActive = data.isActive;
        }
        return v;
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { sku: string };
        create: Omit<StoreState["variants"][number], "id">;
        update: Partial<StoreState["variants"][number]>;
      }) => {
        const idx = state.variants.findIndex((v) => v.sku === where.sku);
        if (idx >= 0) {
          const updated = { ...state.variants[idx]!, ...update };
          state.variants[idx] = updated;
          return updated;
        }
        const created = { id: nextUuid(), ...create };
        state.variants.push(created);
        return created;
      },
    },
    cart: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; userId?: string; sessionToken?: string };
      }) => {
        const cart = state.carts.find((c) =>
          where.id
            ? c.id === where.id
            : where.userId
              ? c.userId === where.userId
              : c.sessionToken === where.sessionToken,
        );
        return cart ? hydrateCart(cart) : null;
      },
      upsert: async ({
        where,
        create,
      }: {
        where: { userId?: string; sessionToken?: string };
        create: { userId?: string; sessionToken?: string };
      }) => {
        const existing = state.carts.find((c) =>
          where.userId
            ? c.userId === where.userId
            : c.sessionToken === where.sessionToken,
        );
        if (existing) return existing;
        const now = new Date();
        const created = {
          id: nextUuid(),
          userId: create.userId ?? null,
          sessionToken: create.sessionToken ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.carts.push(created);
        return created;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        state.cartItems = state.cartItems.filter((ci) => ci.cartId !== where.id);
        state.carts = state.carts.filter((c) => c.id !== where.id);
      },
    },
    cartItem: {
      findUnique: async ({
        where,
      }: {
        where: { cartId_variantId: { cartId: string; variantId: string } };
      }) =>
        state.cartItems.find(
          (ci) =>
            ci.cartId === where.cartId_variantId.cartId &&
            ci.variantId === where.cartId_variantId.variantId,
        ) ?? null,
      findMany: async ({ where }: { where: { cartId: string } }) =>
        state.cartItems.filter((ci) => ci.cartId === where.cartId),
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { cartId_variantId: { cartId: string; variantId: string } };
        update: { quantity: number };
        create: { cartId: string; variantId: string; quantity: number };
      }) => {
        const idx = state.cartItems.findIndex(
          (ci) =>
            ci.cartId === where.cartId_variantId.cartId &&
            ci.variantId === where.cartId_variantId.variantId,
        );
        if (idx >= 0) {
          state.cartItems[idx] = { ...state.cartItems[idx]!, ...update };
          return state.cartItems[idx]!;
        }
        const created = { id: nextUuid(), ...create };
        state.cartItems.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { cartId_variantId: { cartId: string; variantId: string } };
        data: { quantity: number };
      }) => {
        const idx = state.cartItems.findIndex(
          (ci) =>
            ci.cartId === where.cartId_variantId.cartId &&
            ci.variantId === where.cartId_variantId.variantId,
        );
        state.cartItems[idx] = { ...state.cartItems[idx]!, ...data };
        return state.cartItems[idx]!;
      },
      deleteMany: async ({
        where,
      }: {
        where: { cartId: string; variantId?: string };
      }) => {
        const before = state.cartItems.length;
        state.cartItems = state.cartItems.filter(
          (ci) =>
            !(
              ci.cartId === where.cartId &&
              (where.variantId === undefined || ci.variantId === where.variantId)
            ),
        );
        return { count: before - state.cartItems.length };
      },
    },
    coupon: {
      findUnique: async ({ where }: { where: { code: string } }) =>
        state.coupons.find((c) => c.code === where.code) ?? null,
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id: string;
          isActive?: boolean;
          usedCount?: { lt?: number };
        };
        data: { usedCount: { increment: number } };
      }) => {
        if (simulateConcurrentCouponExhaustion) {
          return { count: 0 };
        }
        let count = 0;
        for (const c of state.coupons) {
          if (c.id !== where.id) continue;
          if (typeof where.isActive === "boolean" && c.isActive !== where.isActive) continue;
          if (where.usedCount?.lt !== undefined && c.usedCount >= where.usedCount.lt) {
            continue;
          }
          c.usedCount += data.usedCount.increment;
          count += 1;
        }
        return { count };
      },
    },
    order: {
      findUnique: async ({ where }: { where: { id?: string; orderNumber?: string } }) => {
        const order = state.orders.find((o) =>
          where.id ? o.id === where.id : o.orderNumber === where.orderNumber,
        );
        if (!order) return null;
        return {
          ...order,
          items: state.orderItems.filter((oi) => oi.orderId === order.id),
          payments: state.payments.filter((p) => p.orderId === order.id),
        };
      },
      create: async ({
        data,
      }: {
        data: {
          orderNumber: string;
          userId: string;
          addressSnapshot: Record<string, unknown>;
          subtotalInPaise: number;
          discountInPaise: number;
          shippingInPaise: number;
          totalInPaise: number;
          couponId: string | null;
          status: OrderStatus;
          items: {
            create: Array<{
              variantId: string;
              productNameSnapshot: string;
              variantLabelSnapshot: string;
              unitPriceInPaise: number;
              quantity: number;
            }>;
          };
          payments: {
            create: Array<{
              provider: PaymentProvider;
              amountInPaise: number;
              status: PaymentStatus;
            }>;
          };
        };
      }) => {
        const now = new Date();
        const order = {
          id: nextUuid(),
          orderNumber: data.orderNumber,
          userId: data.userId,
          addressSnapshot: data.addressSnapshot,
          subtotalInPaise: data.subtotalInPaise,
          discountInPaise: data.discountInPaise,
          shippingInPaise: data.shippingInPaise,
          totalInPaise: data.totalInPaise,
          couponId: data.couponId,
          status: data.status,
          createdAt: now,
          updatedAt: now,
        };
        state.orders.push(order);

        const createdItems = data.items.create.map((item) => {
          const row = { id: nextUuid(), orderId: order.id, ...item };
          state.orderItems.push(row);
          return row;
        });

        const createdPayments = data.payments.create.map((payment) => {
          const row = {
            id: nextUuid(),
            orderId: order.id,
            providerOrderId: null,
            providerPaymentId: null,
            createdAt: now,
            ...payment,
          };
          state.payments.push(row);
          return row;
        });

        return {
          ...order,
          items: createdItems,
          payments: createdPayments,
        };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: OrderStatus };
        data: { status: OrderStatus };
      }) => {
        if (simulateConcurrentOrderStatusChange) {
          return { count: 0 };
        }
        let count = 0;
        for (const o of state.orders) {
          if (o.id === where.id && o.status === where.status) {
            o.status = data.status;
            o.updatedAt = new Date();
            count += 1;
          }
        }
        return { count };
      },
    },
    orderItem: {},
    payment: {},
    review: {
      aggregate: async ({ where }: { where: { productId: string } }) => {
        const rows = state.reviews.filter((r) => r.productId === where.productId);
        if (rows.length === 0) {
          return { _avg: { rating: null }, _count: { _all: 0 } };
        }
        const sum = rows.reduce((acc, r) => acc + r.rating, 0);
        return {
          _avg: { rating: sum / rows.length },
          _count: { _all: rows.length },
        };
      },
    },
    $transaction: async <T>(
      fn: (tx: DbTransactionClient) => Promise<T>,
    ): Promise<T> => {
      const snapshot = cloneState(state);
      try {
        return await fn(client as unknown as DbTransactionClient);
      } catch (err) {
        state = snapshot;
        throw err;
      }
    },
  };

  return {
    db: client as unknown as DbWithTransaction,
    getState: () => state,
    stockUpdateLog,
    setSimulateConcurrentCouponExhaustion: (val: boolean) => {
      simulateConcurrentCouponExhaustion = val;
    },
    setSimulateConcurrentOrderStatusChange: (val: boolean) => {
      simulateConcurrentOrderStatusChange = val;
    },
  };
}

test("integer paise coupon, shipping, and total math helpers", () => {
  const pctDiscount = computeCouponDiscountInPaise(10005, {
    code: "WELCOME10",
    discountType: DiscountType.PERCENTAGE,
    discountValue: 10,
    minOrderInPaise: 5000,
  });
  assert.equal(pctDiscount, 1000); // Math.floor(1000.5)

  const cappedFixed = computeCouponDiscountInPaise(15000, {
    code: "FLAT200",
    discountType: DiscountType.FIXED,
    discountValue: 20000,
    minOrderInPaise: 10000,
  });
  assert.equal(cappedFixed, 15000);

  assert.throws(
    () =>
      computeCouponDiscountInPaise(49900, {
        code: "WELCOME10",
        discountType: DiscountType.PERCENTAGE,
        discountValue: 10,
        minOrderInPaise: 50000,
      }),
    InvalidCouponError,
  );

  assert.equal(computeShippingInPaise(99899), 7900);
  assert.equal(computeShippingInPaise(99900), 0);
  assert.equal(computeShippingInPaise(0), 0);

  const totals = computeOrderTotals({
    subtotalInPaise: 100000,
    discountInPaise: 120000,
    shippingInPaise: 7900,
  });
  assert.equal(totals.discountInPaise, 100000);
  assert.equal(totals.totalInPaise, 7900);
});

test("Zod validation rejects float paise, invalid UUIDs, negative qty, and inverted price range", async () => {
  const { db } = createMockDb();

  await assert.rejects(
    () =>
      listProducts(
        { minPriceInPaise: 50000, maxPriceInPaise: 10000 },
        db,
      ),
    ValidationError,
  );

  await assert.rejects(
    () => listProducts({ minPriceInPaise: 19.99 }, db),
    ValidationError,
  );

  await assert.rejects(
    () => addToCart({ variantId: "not-a-uuid", quantity: 1 }, db),
    ValidationError,
  );

  await assert.rejects(
    () =>
      updateCartItemQuantity(
        { userId: UUID.user1, variantId: UUID.varA, quantity: -1 },
        db,
      ),
    ValidationError,
  );

  await assert.rejects(
    () =>
      upsertProductVariant(
        {
          productId: UUID.prod1,
          sku: "BAD-PRICE",
          priceInPaise: 50000,
          compareAtPriceInPaise: 40000,
          stockQuantity: 5,
        },
        db,
      ),
    ValidationError,
  );
});

test("catalog filtering by category + subcategories, search, price sort pagination, and product detail", async () => {
  const { db } = createMockDb();

  const elecResult = await listProducts(
    { categorySlug: "electronics", sortBy: "price_desc", page: 1, pageSize: 1 },
    db,
  );
  assert.equal(elecResult.totalCount, 2);
  assert.equal(elecResult.totalPages, 2);
  assert.equal(elecResult.items[0]?.slug, "anc-headphones");
  assert.equal(elecResult.items[0]?.minPriceInPaise, 80000);

  const elecPage2 = await listProducts(
    { categorySlug: "electronics", sortBy: "price_desc", page: 2, pageSize: 1 },
    db,
  );
  assert.equal(elecPage2.items[0]?.slug, "mechanical-keyboard");

  const searchRes = await listProducts({ search: "CP-001" }, db);
  assert.equal(searchRes.totalCount, 1);
  assert.equal(searchRes.items[0]?.slug, "ceramic-pour-over");

  const detail = await getProductBySlug({ slug: "mechanical-keyboard" }, db);
  assert.equal(detail.reviewsSummary.reviewCount, 2);
  assert.equal(detail.reviewsSummary.averageRating, 4.5);

  await assert.rejects(
    () => getProductBySlug({ slug: "missing-product" }, db),
    NotFoundError,
  );
});

test("cart management: add, stock check, quantity=0 removal, clear, and guest merge", async () => {
  const { db } = createMockDb();

  const guestCart = await addToCart(
    { sessionToken: "guest-session-12345", variantId: UUID.varA, quantity: 3 },
    db,
  );
  assert.equal(guestCart.itemCount, 3);
  assert.equal(guestCart.subtotalInPaise, 150000);
  assert.equal(guestCart.savingsInPaise, 30000);

  await assert.rejects(
    () =>
      addToCart(
        { sessionToken: "guest-session-12345", variantId: UUID.varA, quantity: 3 },
        db,
      ),
    InsufficientStockError,
  );

  await addToCart(
    { userId: UUID.user1, variantId: UUID.varA, quantity: 4 },
    db,
  );

  const merged = await mergeGuestCart(
    { userId: UUID.user1, sessionToken: "guest-session-12345" },
    db,
  );
  assert.equal(merged.items[0]?.quantity, 5); // clamped to stockQuantity=5

  const afterRemove = await updateCartItemQuantity(
    { userId: UUID.user1, variantId: UUID.varA, quantity: 0 },
    db,
  );
  assert.equal(afterRemove.itemCount, 0);

  await addToCart({ userId: UUID.user1, variantId: UUID.varC, quantity: 2 }, db);
  const removed = await removeCartItem(
    { userId: UUID.user1, variantId: UUID.varC },
    db,
  );
  assert.equal(removed.uniqueItemCount, 0);

  await addToCart({ userId: UUID.user1, variantId: UUID.varC, quantity: 1 }, db);
  await clearCart({ userId: UUID.user1 }, db);
  const finalCart = await getCart({ userId: UUID.user1 }, db);
  assert.equal(finalCart.itemCount, 0);
});

test("atomic checkoutOrder: succeeds with coupon, snapshots, deadlock-safe order, and clears cart", async () => {
  const harness = createMockDb();
  const { db, stockUpdateLog } = harness;

  // Add varB first, then varA -> checkout must still decrement varA before varB
  await addToCart({ userId: UUID.user1, variantId: UUID.varB, quantity: 1 }, db);
  await addToCart({ userId: UUID.user1, variantId: UUID.varA, quantity: 2 }, db);

  const order = await checkoutOrder(
    {
      userId: UUID.user1,
      addressId: UUID.addr1,
      couponCode: "welcome10",
      paymentProvider: PaymentProvider.RAZORPAY,
    },
    db,
  );

  assert.match(order.orderNumber, /^SC-2026-[0-9A-F]{8}$/);
  assert.equal(order.subtotalInPaise, 180000); // 2*50000 + 1*80000
  assert.equal(order.discountInPaise, 18000); // 10%
  assert.equal(order.shippingInPaise, 0); // net 162000 >= 99900
  assert.equal(order.totalInPaise, 162000);
  assert.equal(order.items.length, 2);
  assert.equal(order.payments[0]?.amountInPaise, 162000);
  assert.equal(order.addressSnapshot.city, "Bengaluru");
  assert.deepEqual(stockUpdateLog, [UUID.varA, UUID.varB]);

  const cartAfter = await getCart({ userId: UUID.user1 }, db);
  assert.equal(cartAfter.itemCount, 0);

  const state = harness.getState();
  assert.equal(state.variants.find((v) => v.id === UUID.varA)?.stockQuantity, 3);
  assert.equal(state.variants.find((v) => v.id === UUID.varB)?.stockQuantity, 1);
  assert.equal(state.coupons.find((c) => c.code === "WELCOME10")?.usedCount, 1);
});

test("atomic checkoutOrder rolls back all stock decrements when a later item lacks stock", async () => {
  const harness = createMockDb();
  const { db } = harness;

  await addToCart({ userId: UUID.user1, variantId: UUID.varA, quantity: 2 }, db);
  await addToCart({ userId: UUID.user1, variantId: UUID.varB, quantity: 2 }, db);

  // Simulate another buyer purchasing 1 unit of varB right before checkout
  harness.getState().variants.find((v) => v.id === UUID.varB)!.stockQuantity = 1;

  await assert.rejects(
    () =>
      checkoutOrder(
        {
          userId: UUID.user1,
          addressId: UUID.addr1,
          couponCode: "WELCOME10",
        },
        db,
      ),
    InsufficientStockError,
  );

  // Verify transaction rolled back varA stock, coupon usedCount, orders, and cart items
  const state = harness.getState();
  assert.equal(state.variants.find((v) => v.id === UUID.varA)?.stockQuantity, 5);
  assert.equal(state.coupons.find((c) => c.code === "WELCOME10")?.usedCount, 0);
  assert.equal(state.orders.length, 0);
  const cartAfterFailure = await getCart({ userId: UUID.user1 }, db);
  assert.equal(cartAfterFailure.uniqueItemCount, 2);
  assert.equal(cartAfterFailure.itemCount, 4);
});

test("atomic checkoutOrder rejects address IDOR, empty cart, and concurrent coupon exhaustion", async () => {
  const harness = createMockDb();
  const { db } = harness;

  await assert.rejects(
    () => checkoutOrder({ userId: UUID.user1, addressId: UUID.addr1 }, db),
    EmptyCartError,
  );

  await addToCart({ userId: UUID.user1, variantId: UUID.varA, quantity: 1 }, db);

  await assert.rejects(
    () => checkoutOrder({ userId: UUID.user1, addressId: UUID.addr2 }, db),
    ForbiddenError,
  );

  harness.setSimulateConcurrentCouponExhaustion(true);
  await assert.rejects(
    () =>
      checkoutOrder(
        {
          userId: UUID.user1,
          addressId: UUID.addr1,
          couponCode: "LASTONE",
        },
        db,
      ),
    InvalidCouponError,
  );

  // Stock rolled back cleanly after coupon failure
  assert.equal(
    harness.getState().variants.find((v) => v.id === UUID.varA)?.stockQuantity,
    5,
  );
});

test("admin category cycle guard and order status transition + stock restoration", async () => {
  const harness = createMockDb();
  const { db } = harness;

  await assert.rejects(
    () => updateCategory({ id: UUID.catRoot, parentId: UUID.catChild }, db),
    ValidationError,
  );

  await addToCart({ userId: UUID.user1, variantId: UUID.varA, quantity: 2 }, db);
  const order = await checkoutOrder(
    { userId: UUID.user1, addressId: UUID.addr1 },
    db,
  );

  const confirmed = await updateOrderStatus(
    { orderId: order.id, status: OrderStatus.CONFIRMED },
    db,
  );
  assert.equal(confirmed.status, OrderStatus.CONFIRMED);

  // Invalid jump PENDING/CONFIRMED -> DELIVERED
  await assert.rejects(
    () =>
      updateOrderStatus(
        { orderId: order.id, status: OrderStatus.DELIVERED },
        db,
      ),
    InvalidOrderTransitionError,
  );

  // Concurrent status conflict guard
  harness.setSimulateConcurrentOrderStatusChange(true);
  await assert.rejects(
    () =>
      updateOrderStatus(
        { orderId: order.id, status: OrderStatus.CANCELLED },
        db,
      ),
    ConflictError,
  );
  harness.setSimulateConcurrentOrderStatusChange(false);

  // Cancel restores stock atomically
  const cancelled = await updateOrderStatus(
    { orderId: order.id, status: OrderStatus.CANCELLED },
    db,
  );
  assert.equal(cancelled.status, OrderStatus.CANCELLED);
  assert.equal(
    harness.getState().variants.find((v) => v.id === UUID.varA)?.stockQuantity,
    5,
  );
  assert.equal(UserRole.ADMIN, "ADMIN");
});

test("regression (BUG-CHECKOUT-ORDER-IDOR): getOrderByNumber enforces userId or isAdmin", async () => {
  const { db } = createMockDb();

  await addToCart({ userId: UUID.user1, variantId: UUID.varA, quantity: 1 }, db);
  const order = await checkoutOrder(
    { userId: UUID.user1, addressId: UUID.addr1 },
    db,
  );

  // Missing userId when isAdmin defaults to false must be rejected
  await assert.rejects(
    () => getOrderByNumber({ orderNumber: order.orderNumber }, db),
    ValidationError,
  );

  // Mismatched userId must throw ForbiddenError
  await assert.rejects(
    () =>
      getOrderByNumber(
        { orderNumber: order.orderNumber, userId: UUID.user2 },
        db,
      ),
    ForbiddenError,
  );

  // Owner succeeds
  const ownOrder = await getOrderByNumber(
    { orderNumber: order.orderNumber, userId: UUID.user1 },
    db,
  );
  assert.equal(ownOrder.orderNumber, order.orderNumber);
  assert.equal(ownOrder.userId, UUID.user1);

  // Admin succeeds even without userId
  const adminOrder = await getOrderByNumber(
    { orderNumber: order.orderNumber, isAdmin: true },
    db,
  );
  assert.equal(adminOrder.orderNumber, order.orderNumber);
});

test("regression (BUG-CATALOG-PRICE-SORT): price-filtered price_asc and price_desc match returned minPriceInPaise", async () => {
  const harness = createMockDb();
  const { db } = harness;

  // Add a lower-priced active variant (10000 paise) to prod1 (which also has 50000 paise)
  await upsertProductVariant(
    {
      productId: UUID.prod1,
      sku: "KB-MINI",
      size: "60%",
      color: "White",
      priceInPaise: 10000,
      stockQuantity: 4,
      isActive: true,
    },
    db,
  );

  // With minPriceInPaise=25000:
  // prod3=30000, prod1 filtered min=50000 (10000 excluded), prod2=80000
  const ascPage1 = await listProducts(
    { minPriceInPaise: 25000, sortBy: "price_asc", page: 1, pageSize: 2 },
    db,
  );
  const ascPage2 = await listProducts(
    { minPriceInPaise: 25000, sortBy: "price_asc", page: 2, pageSize: 2 },
    db,
  );
  const ascAll = [...ascPage1.items, ...ascPage2.items];
  assert.deepEqual(
    ascAll.map((item) => item.slug),
    ["ceramic-pour-over", "mechanical-keyboard", "anc-headphones"],
  );
  assert.deepEqual(
    ascAll.map((item) => item.minPriceInPaise),
    [30000, 50000, 80000],
  );
  assert.deepEqual(
    ascAll.find((item) => item.slug === "mechanical-keyboard")?.variants.map((v) => v.priceInPaise),
    [50000],
  );

  const descResult = await listProducts(
    { minPriceInPaise: 25000, sortBy: "price_desc", page: 1, pageSize: 10 },
    db,
  );
  assert.deepEqual(
    descResult.items.map((item) => item.slug),
    ["anc-headphones", "mechanical-keyboard", "ceramic-pour-over"],
  );
  assert.deepEqual(
    descResult.items.map((item) => item.minPriceInPaise),
    [80000, 50000, 30000],
  );
});

test("regression (EDGE-CATALOG-EMPTY-SEARCH): empty and whitespace search strings act as no-op filters", async () => {
  const { db } = createMockDb();

  const emptySearch = await listProducts({ search: "" }, db);
  assert.equal(emptySearch.totalCount, 3);
  assert.equal(emptySearch.items.length, 3);

  const whitespaceSearch = await listProducts({ search: "   " }, db);
  assert.equal(whitespaceSearch.totalCount, 3);
  assert.equal(whitespaceSearch.items.length, 3);
});

test("regression (SKU re-parenting guard): upsertProductVariant rejects moving existing SKU to another product", async () => {
  const { db } = createMockDb();

  // KB-001 belongs to UUID.prod1; attempting to upsert it under UUID.prod2 must throw ConflictError
  await assert.rejects(
    () =>
      upsertProductVariant(
        {
          productId: UUID.prod2,
          sku: "KB-001",
          priceInPaise: 55000,
          stockQuantity: 3,
        },
        db,
      ),
    ConflictError,
  );

  // Updating KB-001 under its owning product UUID.prod1 still succeeds
  const updated = await upsertProductVariant(
    {
      productId: UUID.prod1,
      sku: "KB-001",
      priceInPaise: 52000,
      stockQuantity: 8,
    },
    db,
  );
  assert.equal(updated.productId, UUID.prod1);
  assert.equal(updated.priceInPaise, 52000);
  assert.equal(updated.stockQuantity, 8);
});
