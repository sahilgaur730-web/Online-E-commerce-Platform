import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  OrderStatus,
  PaymentProvider,
  Prisma,
  prisma,
} from "../prisma";
import {
  EmptyCartError,
  ForbiddenError,
  InsufficientStockError,
  InvalidCouponError,
  NotFoundError,
  ConflictError,
} from "./errors";
import {
  AddressSnapshot,
  CheckoutOrderResult,
  DbClient,
  DbWithTransaction,
  OrderDetail,
  OrderSummary,
  PaginatedResult,
  computeCouponDiscountInPaise,
  computeOrderTotals,
  computeShippingInPaise,
  paiseSchema,
  parseInput,
  uuidSchema,
} from "./types";

const paymentProviderValues = ["RAZORPAY", "STRIPE", "COD"] as const;
const orderStatusValues = [
  "PENDING",
  "CONFIRMED",
  "PACKED",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
] as const;

export const checkoutOrderSchema = z.object({
  userId: uuidSchema,
  addressId: uuidSchema,
  couponCode: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .transform((val) => val.toUpperCase())
    .optional(),
  paymentProvider: z.enum(paymentProviderValues).default("RAZORPAY"),
  shippingInPaise: paiseSchema.optional(),
});

export type CheckoutOrderInput = z.input<typeof checkoutOrderSchema>;

export const getOrderByNumberSchema = z
  .object({
    orderNumber: z.string().trim().min(1, "orderNumber is required"),
    userId: uuidSchema.optional(),
    isAdmin: z.boolean().default(false),
  })
  .refine((val) => val.isAdmin || Boolean(val.userId), {
    message: "userId is required unless isAdmin is true",
    path: ["userId"],
  });

export type GetOrderByNumberInput = z.input<typeof getOrderByNumberSchema>;

export const listUserOrdersSchema = z.object({
  userId: uuidSchema,
  status: z.enum(orderStatusValues).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListUserOrdersInput = z.input<typeof listUserOrdersSchema>;

export function generateOrderNumber(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const suffix = randomBytes(4).toString("hex").toUpperCase();
  return `SC-${year}-${suffix}`;
}

function formatVariantLabel(variant: {
  sku: string;
  size: string | null;
  color: string | null;
}): string {
  const parts = [variant.size, variant.color].filter(
    (part): part is string => Boolean(part && part.trim().length > 0),
  );
  return parts.length > 0 ? parts.join(" / ") : variant.sku;
}

function mapAddressToSnapshot(address: {
  id: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}): AddressSnapshot {
  return {
    id: address.id,
    fullName: address.fullName,
    phone: address.phone,
    line1: address.line1,
    line2: address.line2,
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country,
  };
}

type HydratedOrder = {
  id: string;
  orderNumber: string;
  userId: string;
  addressSnapshot: Prisma.JsonValue;
  subtotalInPaise: number;
  discountInPaise: number;
  shippingInPaise: number;
  totalInPaise: number;
  couponId: string | null;
  status: OrderStatus;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    variantId: string;
    productNameSnapshot: string;
    variantLabelSnapshot: string;
    unitPriceInPaise: number;
    quantity: number;
  }>;
  payments: Array<{
    id: string;
    provider: PaymentProvider;
    providerOrderId: string | null;
    providerPaymentId: string | null;
    amountInPaise: number;
    status: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
    createdAt: Date;
  }>;
};

export function mapOrderToDetail(order: HydratedOrder): OrderDetail {
  const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const addressSnapshot = order.addressSnapshot as unknown as AddressSnapshot;

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    userId: order.userId,
    status: order.status,
    subtotalInPaise: order.subtotalInPaise,
    discountInPaise: order.discountInPaise,
    shippingInPaise: order.shippingInPaise,
    totalInPaise: order.totalInPaise,
    couponId: order.couponId,
    addressSnapshot,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    itemCount,
    items: order.items.map((item) => ({
      id: item.id,
      variantId: item.variantId,
      productNameSnapshot: item.productNameSnapshot,
      variantLabelSnapshot: item.variantLabelSnapshot,
      unitPriceInPaise: item.unitPriceInPaise,
      quantity: item.quantity,
      lineTotalInPaise: item.unitPriceInPaise * item.quantity,
    })),
    payments: order.payments,
  };
}

function isOrderNumberConflict(error: unknown): boolean {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  ) {
    const meta = (error as { meta?: { target?: unknown } }).meta;
    if (Array.isArray(meta?.target)) {
      return meta.target.some((field) =>
        String(field).includes("order"),
      );
    }
    return true;
  }
  return false;
}

export async function checkoutOrder(
  rawInput: CheckoutOrderInput,
  db: DbWithTransaction = prisma,
): Promise<CheckoutOrderResult> {
  const input = parseInput(checkoutOrderSchema, rawInput);
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await db.$transaction(async (tx) => {
        const address = await tx.address.findUnique({
          where: { id: input.addressId },
        });

        if (!address) {
          throw new NotFoundError("Address", input.addressId);
        }

        if (address.userId !== input.userId) {
          throw new ForbiddenError("Address does not belong to the user.");
        }

        const cart = await tx.cart.findUnique({
          where: { userId: input.userId },
          include: {
            items: {
              orderBy: { variantId: "asc" },
              include: {
                variant: {
                  include: {
                    product: {
                      select: {
                        id: true,
                        name: true,
                        isActive: true,
                      },
                    },
                  },
                },
              },
            },
          },
        });

        if (!cart || cart.items.length === 0) {
          throw new EmptyCartError();
        }

        // Deadlock prevention: always process variants in ascending variantId order
        const sortedItems = [...cart.items].sort((a, b) =>
          a.variantId.localeCompare(b.variantId),
        );

        let subtotalInPaise = 0;

        for (const item of sortedItems) {
          if (!item.variant.isActive || !item.variant.product.isActive) {
            throw new ConflictError(
              `Product "${item.variant.product.name}" (${item.variant.sku}) is no longer active.`,
            );
          }

          const stockUpdate = await tx.productVariant.updateMany({
            where: {
              id: item.variantId,
              isActive: true,
              stockQuantity: { gte: item.quantity },
            },
            data: {
              stockQuantity: { decrement: item.quantity },
            },
          });

          if (stockUpdate.count === 0) {
            const latestVariant = await tx.productVariant.findUnique({
              where: { id: item.variantId },
              select: { stockQuantity: true, sku: true },
            });
            throw new InsufficientStockError(
              item.variantId,
              item.quantity,
              latestVariant?.stockQuantity ?? 0,
              latestVariant?.sku ?? item.variant.sku,
            );
          }

          subtotalInPaise += item.variant.priceInPaise * item.quantity;
        }

        let couponId: string | null = null;
        let discountInPaise = 0;

        if (input.couponCode) {
          const now = new Date();
          const coupon = await tx.coupon.findUnique({
            where: { code: input.couponCode },
          });

          if (!coupon) {
            throw new InvalidCouponError(
              input.couponCode,
              "coupon code does not exist.",
            );
          }

          if (!coupon.isActive) {
            throw new InvalidCouponError(coupon.code, "coupon is inactive.");
          }

          if (coupon.expiresAt && coupon.expiresAt <= now) {
            throw new InvalidCouponError(coupon.code, "coupon has expired.");
          }

          if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
            throw new InvalidCouponError(
              coupon.code,
              "coupon usage limit has been reached.",
            );
          }

          discountInPaise = computeCouponDiscountInPaise(subtotalInPaise, {
            code: coupon.code,
            discountType: coupon.discountType,
            discountValue: coupon.discountValue,
            minOrderInPaise: coupon.minOrderInPaise,
          });

          const couponClaim = await tx.coupon.updateMany({
            where: {
              id: coupon.id,
              isActive: true,
              ...(coupon.maxUses !== null
                ? { usedCount: { lt: coupon.maxUses } }
                : {}),
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            data: {
              usedCount: { increment: 1 },
            },
          });

          if (couponClaim.count === 0) {
            throw new InvalidCouponError(
              coupon.code,
              "coupon could not be redeemed concurrently.",
            );
          }

          couponId = coupon.id;
        }

        const netSubtotalInPaise = Math.max(0, subtotalInPaise - discountInPaise);
        const shippingInPaise = computeShippingInPaise(
          netSubtotalInPaise,
          input.shippingInPaise,
        );
        const totals = computeOrderTotals({
          subtotalInPaise,
          discountInPaise,
          shippingInPaise,
        });

        const addressSnapshot = mapAddressToSnapshot(address);
        const orderNumber = generateOrderNumber();

        const createdOrder = await tx.order.create({
          data: {
            orderNumber,
            userId: input.userId,
            addressSnapshot: addressSnapshot as unknown as Prisma.InputJsonValue,
            subtotalInPaise: totals.subtotalInPaise,
            discountInPaise: totals.discountInPaise,
            shippingInPaise: totals.shippingInPaise,
            totalInPaise: totals.totalInPaise,
            couponId,
            status: OrderStatus.PENDING,
            items: {
              create: sortedItems.map((item) => ({
                variantId: item.variantId,
                productNameSnapshot: item.variant.product.name,
                variantLabelSnapshot: formatVariantLabel(item.variant),
                unitPriceInPaise: item.variant.priceInPaise,
                quantity: item.quantity,
              })),
            },
            payments: {
              create: [
                {
                  provider: input.paymentProvider as PaymentProvider,
                  amountInPaise: totals.totalInPaise,
                  status: "PENDING",
                },
              ],
            },
          },
          include: {
            items: true,
            payments: true,
          },
        });

        await tx.cartItem.deleteMany({
          where: { cartId: cart.id },
        });

        return mapOrderToDetail(createdOrder);
      });
    } catch (error) {
      if (attempt < maxAttempts && isOrderNumberConflict(error)) {
        continue;
      }
      throw error;
    }
  }

  throw new ConflictError("Could not allocate a unique order number.");
}

export async function getOrderByNumber(
  rawInput: GetOrderByNumberInput,
  db: DbClient = prisma,
): Promise<OrderDetail> {
  const input = parseInput(getOrderByNumberSchema, rawInput);

  const order = await db.order.findUnique({
    where: { orderNumber: input.orderNumber },
    include: {
      items: true,
      payments: true,
    },
  });

  if (!order) {
    throw new NotFoundError("Order", input.orderNumber);
  }

  if (!input.isAdmin && (!input.userId || order.userId !== input.userId)) {
    throw new ForbiddenError("You do not have access to this order.");
  }

  return mapOrderToDetail(order);
}

export async function listUserOrders(
  rawInput: ListUserOrdersInput,
  db: DbClient = prisma,
): Promise<PaginatedResult<OrderSummary>> {
  const input = parseInput(listUserOrdersSchema, rawInput);
  const skip = (input.page - 1) * input.pageSize;

  const where: Prisma.OrderWhereInput = {
    userId: input.userId,
    ...(input.status ? { status: input.status } : {}),
  };

  const [totalCount, orders] = await Promise.all([
    db.order.count({ where }),
    db.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: input.pageSize,
      include: {
        items: {
          select: { quantity: true },
        },
      },
    }),
  ]);

  const items: OrderSummary[] = orders.map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    userId: order.userId,
    status: order.status,
    subtotalInPaise: order.subtotalInPaise,
    discountInPaise: order.discountInPaise,
    shippingInPaise: order.shippingInPaise,
    totalInPaise: order.totalInPaise,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    itemCount: order.items.reduce((sum, i) => sum + i.quantity, 0),
  }));

  return {
    items,
    totalCount,
    page: input.page,
    pageSize: input.pageSize,
    totalPages: totalCount === 0 ? 0 : Math.ceil(totalCount / input.pageSize),
  };
}
