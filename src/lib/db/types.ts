import { z } from "zod";
import {
  DiscountType,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  PrismaClient,
} from "../prisma";
import { InvalidCouponError, ValidationError } from "./errors";

export type DbModels = Pick<
  PrismaClient,
  | "user"
  | "address"
  | "category"
  | "product"
  | "productImage"
  | "productVariant"
  | "cart"
  | "cartItem"
  | "wishlistItem"
  | "coupon"
  | "order"
  | "orderItem"
  | "payment"
  | "review"
>;

export type DbClient = DbModels | PrismaClient | Prisma.TransactionClient;

export type DbTransactionClient = Prisma.TransactionClient;

export type DbWithTransaction = DbModels & {
  $transaction: <T>(
    fn: (tx: DbTransactionClient) => Promise<T>,
  ) => Promise<T>;
};

export const uuidSchema = z.string().uuid("Must be a valid UUID");

export const paiseSchema = z
  .number()
  .int("Amount in paise must be an integer")
  .nonnegative("Amount in paise cannot be negative");

export const positiveIntSchema = z
  .number()
  .int("Quantity must be an integer")
  .positive("Quantity must be greater than zero");

export const nonNegativeIntSchema = z
  .number()
  .int("Value must be an integer")
  .nonnegative("Value cannot be negative");

export const paginationSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export function parseInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      path: issue.path.join(".") || "input",
      message: issue.message,
    }));
    const firstMessage = issues[0]?.message ?? "Invalid input";
    throw new ValidationError(`Validation failed: ${firstMessage}`, issues);
  }
  return result.data;
}

export const FREE_SHIPPING_THRESHOLD_IN_PAISE = 99900; // ₹999.00
export const STANDARD_SHIPPING_IN_PAISE = 7900; // ₹79.00

export function computeCouponDiscountInPaise(
  subtotalInPaise: number,
  coupon: {
    code: string;
    discountType: DiscountType;
    discountValue: number;
    minOrderInPaise: number;
  },
): number {
  const validSubtotal = parseInput(paiseSchema, subtotalInPaise);

  if (validSubtotal < coupon.minOrderInPaise) {
    throw new InvalidCouponError(
      coupon.code,
      `minimum order amount is ${coupon.minOrderInPaise} paise.`,
    );
  }

  let rawDiscount = 0;
  if (coupon.discountType === DiscountType.PERCENTAGE) {
    rawDiscount = Math.floor((validSubtotal * coupon.discountValue) / 100);
  } else {
    rawDiscount = coupon.discountValue;
  }

  return Math.min(validSubtotal, Math.max(0, rawDiscount));
}

export function computeShippingInPaise(
  netSubtotalInPaise: number,
  explicitShippingInPaise?: number,
): number {
  if (explicitShippingInPaise !== undefined) {
    return parseInput(paiseSchema, explicitShippingInPaise);
  }
  const validNet = parseInput(paiseSchema, netSubtotalInPaise);
  if (validNet === 0) {
    return 0;
  }
  return validNet >= FREE_SHIPPING_THRESHOLD_IN_PAISE
    ? 0
    : STANDARD_SHIPPING_IN_PAISE;
}

export function computeOrderTotals(params: {
  subtotalInPaise: number;
  discountInPaise: number;
  shippingInPaise: number;
}): {
  subtotalInPaise: number;
  discountInPaise: number;
  shippingInPaise: number;
  totalInPaise: number;
} {
  const subtotalInPaise = parseInput(paiseSchema, params.subtotalInPaise);
  const cappedDiscount = Math.min(
    subtotalInPaise,
    parseInput(paiseSchema, params.discountInPaise),
  );
  const shippingInPaise = parseInput(paiseSchema, params.shippingInPaise);
  const totalInPaise = subtotalInPaise - cappedDiscount + shippingInPaise;

  return {
    subtotalInPaise,
    discountInPaise: cappedDiscount,
    shippingInPaise,
    totalInPaise,
  };
}

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ProductVariantView {
  id: string;
  sku: string;
  size: string | null;
  color: string | null;
  priceInPaise: number;
  compareAtPriceInPaise: number | null;
  stockQuantity: number;
  isActive: boolean;
}

export interface ProductImageView {
  id: string;
  url: string;
  altText: string | null;
  sortOrder: number;
}

export interface ProductListItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  brand: string | null;
  isFeatured: boolean;
  isActive: boolean;
  createdAt: Date;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  images: ProductImageView[];
  variants: ProductVariantView[];
  minPriceInPaise: number | null;
}

export interface ProductDetail extends ProductListItem {
  reviewsSummary: {
    averageRating: number | null;
    reviewCount: number;
  };
}

export interface CategoryWithCount {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  parentId: string | null;
  productCount: number;
}

export interface CartItemView {
  id: string;
  variantId: string;
  quantity: number;
  sku: string;
  size: string | null;
  color: string | null;
  unitPriceInPaise: number;
  compareAtPriceInPaise: number | null;
  lineTotalInPaise: number;
  stockQuantity: number;
  isAvailable: boolean;
  product: {
    id: string;
    name: string;
    slug: string;
    imageUrl: string | null;
  };
}

export interface CartSummary {
  cartId: string | null;
  userId: string | null;
  sessionToken: string | null;
  items: CartItemView[];
  uniqueItemCount: number;
  itemCount: number;
  subtotalInPaise: number;
  savingsInPaise: number;
  estimatedShippingInPaise: number;
  estimatedTotalInPaise: number;
}

export interface AddressSnapshot {
  id: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface OrderItemView {
  id: string;
  variantId: string;
  productNameSnapshot: string;
  variantLabelSnapshot: string;
  unitPriceInPaise: number;
  quantity: number;
  lineTotalInPaise: number;
}

export interface PaymentView {
  id: string;
  provider: PaymentProvider;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  amountInPaise: number;
  status: PaymentStatus;
  createdAt: Date;
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  userId: string;
  status: OrderStatus;
  subtotalInPaise: number;
  discountInPaise: number;
  shippingInPaise: number;
  totalInPaise: number;
  createdAt: Date;
  updatedAt: Date;
  itemCount: number;
}

export interface OrderDetail extends OrderSummary {
  couponId: string | null;
  addressSnapshot: AddressSnapshot;
  items: OrderItemView[];
  payments: PaymentView[];
}

export type CheckoutOrderResult = OrderDetail;
