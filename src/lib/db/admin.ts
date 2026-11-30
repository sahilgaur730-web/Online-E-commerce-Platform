import { z } from "zod";
import { DiscountType, OrderStatus, Prisma, prisma } from "../prisma";
import { mapOrderToDetail } from "./checkout";
import {
  ConflictError,
  InvalidOrderTransitionError,
  NotFoundError,
  ValidationError,
} from "./errors";
import {
  DbClient,
  DbWithTransaction,
  OrderDetail,
  OrderSummary,
  PaginatedResult,
  nonNegativeIntSchema,
  paiseSchema,
  parseInput,
  positiveIntSchema,
  uuidSchema,
} from "./types";

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const orderStatusValues = [
  "PENDING",
  "CONFIRMED",
  "PACKED",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
] as const;

export const ALLOWED_ORDER_TRANSITIONS: Record<
  OrderStatus,
  readonly OrderStatus[]
> = {
  PENDING: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  CONFIRMED: [OrderStatus.PACKED, OrderStatus.CANCELLED, OrderStatus.REFUNDED],
  PACKED: [OrderStatus.SHIPPED, OrderStatus.CANCELLED],
  SHIPPED: [OrderStatus.DELIVERED],
  DELIVERED: [OrderStatus.REFUNDED],
  CANCELLED: [],
  REFUNDED: [],
};

export const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .regex(slugRegex, "Slug must be lowercase kebab-case"),
  description: z.string().trim().max(1000).nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
  parentId: uuidSchema.nullable().optional(),
});

export type CreateCategoryInput = z.input<typeof createCategorySchema>;

export const updateCategorySchema = z.object({
  id: uuidSchema,
  name: z.string().trim().min(1).max(120).optional(),
  slug: z
    .string()
    .trim()
    .regex(slugRegex, "Slug must be lowercase kebab-case")
    .optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
  parentId: uuidSchema.nullable().optional(),
});

export type UpdateCategoryInput = z.input<typeof updateCategorySchema>;

export const createProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: z
    .string()
    .trim()
    .regex(slugRegex, "Slug must be lowercase kebab-case"),
  description: z.string().trim().min(1).max(10000),
  categoryId: uuidSchema,
  brand: z.string().trim().max(120).nullable().optional(),
  isFeatured: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export type CreateProductInput = z.input<typeof createProductSchema>;

export const updateProductSchema = z.object({
  id: uuidSchema,
  name: z.string().trim().min(1).max(200).optional(),
  slug: z
    .string()
    .trim()
    .regex(slugRegex, "Slug must be lowercase kebab-case")
    .optional(),
  description: z.string().trim().min(1).max(10000).optional(),
  categoryId: uuidSchema.optional(),
  brand: z.string().trim().max(120).nullable().optional(),
  isFeatured: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export type UpdateProductInput = z.input<typeof updateProductSchema>;

export const upsertProductVariantSchema = z
  .object({
    productId: uuidSchema,
    sku: z.string().trim().min(2).max(64),
    size: z.string().trim().max(64).nullable().optional(),
    color: z.string().trim().max(64).nullable().optional(),
    priceInPaise: paiseSchema,
    compareAtPriceInPaise: paiseSchema.nullable().optional(),
    stockQuantity: nonNegativeIntSchema.default(0),
    isActive: z.boolean().default(true),
  })
  .refine(
    (data) =>
      data.compareAtPriceInPaise === undefined ||
      data.compareAtPriceInPaise === null ||
      data.compareAtPriceInPaise >= data.priceInPaise,
    {
      message: "compareAtPriceInPaise must be >= priceInPaise",
      path: ["compareAtPriceInPaise"],
    },
  );

export type UpsertProductVariantInput = z.input<
  typeof upsertProductVariantSchema
>;

export const updateVariantStockSchema = z.object({
  variantId: uuidSchema,
  stockQuantity: nonNegativeIntSchema,
  isActive: z.boolean().optional(),
});

export type UpdateVariantStockInput = z.input<typeof updateVariantStockSchema>;

export const addProductImageSchema = z.object({
  productId: uuidSchema,
  url: z.string().url("Image URL must be a valid URL"),
  altText: z.string().trim().max(255).nullable().optional(),
  sortOrder: z.number().int().min(0).default(0),
});

export type AddProductImageInput = z.input<typeof addProductImageSchema>;

export const removeProductImageSchema = z.object({
  imageId: uuidSchema,
});

export type RemoveProductImageInput = z.input<typeof removeProductImageSchema>;

export const upsertCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .transform((val) => val.toUpperCase()),
    discountType: z.enum(["PERCENTAGE", "FIXED"]),
    discountValue: positiveIntSchema,
    minOrderInPaise: paiseSchema.default(0),
    maxUses: positiveIntSchema.nullable().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .refine(
    (data) =>
      data.discountType !== "PERCENTAGE" || data.discountValue <= 100,
    {
      message: "Percentage discountValue cannot exceed 100",
      path: ["discountValue"],
    },
  );

export type UpsertCouponInput = z.input<typeof upsertCouponSchema>;

export const updateOrderStatusSchema = z.object({
  orderId: uuidSchema,
  status: z.enum(orderStatusValues),
  restoreStockOnCancel: z.boolean().default(true),
});

export type UpdateOrderStatusInput = z.input<typeof updateOrderStatusSchema>;

export const listAllOrdersSchema = z.object({
  status: z.enum(orderStatusValues).optional(),
  userId: uuidSchema.optional(),
  search: z.string().trim().min(1).max(64).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListAllOrdersInput = z.input<typeof listAllOrdersSchema>;

export async function createCategory(
  rawInput: CreateCategoryInput,
  db: DbClient = prisma,
) {
  const input = parseInput(createCategorySchema, rawInput);
  if (input.parentId) {
    const parent = await db.category.findUnique({
      where: { id: input.parentId },
      select: { id: true },
    });
    if (!parent) {
      throw new NotFoundError("Parent Category", input.parentId);
    }
  }

  return db.category.create({
    data: {
      name: input.name,
      slug: input.slug,
      description: input.description ?? null,
      imageUrl: input.imageUrl ?? null,
      parentId: input.parentId ?? null,
    },
  });
}

export async function updateCategory(
  rawInput: UpdateCategoryInput,
  db: DbClient = prisma,
) {
  const input = parseInput(updateCategorySchema, rawInput);
  const existing = await db.category.findUnique({
    where: { id: input.id },
    select: { id: true },
  });
  if (!existing) {
    throw new NotFoundError("Category", input.id);
  }

  if (input.parentId !== undefined && input.parentId !== null) {
    if (input.parentId === input.id) {
      throw new ValidationError("Category cannot be its own parent.", [
        { path: "parentId", message: "Self-parenting is not allowed" },
      ]);
    }

    const allCategories = await db.category.findMany({
      select: { id: true, parentId: true },
    });
    const parentById = new Map(allCategories.map((c) => [c.id, c.parentId]));
    if (!parentById.has(input.parentId)) {
      throw new NotFoundError("Parent Category", input.parentId);
    }

    let cursor: string | null | undefined = input.parentId;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === input.id) {
        throw new ValidationError(
          "Category hierarchy cycle detected.",
          [{ path: "parentId", message: "Circular parent relationship" }],
        );
      }
      if (seen.has(cursor)) break;
      seen.add(cursor);
      cursor = parentById.get(cursor);
    }
  }

  return db.category.update({
    where: { id: input.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
    },
  });
}

export async function createProduct(
  rawInput: CreateProductInput,
  db: DbClient = prisma,
) {
  const input = parseInput(createProductSchema, rawInput);

  const category = await db.category.findUnique({
    where: { id: input.categoryId },
    select: { id: true },
  });
  if (!category) {
    throw new NotFoundError("Category", input.categoryId);
  }

  return db.product.create({
    data: {
      name: input.name,
      slug: input.slug,
      description: input.description,
      categoryId: input.categoryId,
      brand: input.brand ?? null,
      isFeatured: input.isFeatured,
      isActive: input.isActive,
    },
  });
}

export async function updateProduct(
  rawInput: UpdateProductInput,
  db: DbClient = prisma,
) {
  const input = parseInput(updateProductSchema, rawInput);

  const existing = await db.product.findUnique({
    where: { id: input.id },
    select: { id: true },
  });
  if (!existing) {
    throw new NotFoundError("Product", input.id);
  }

  if (input.categoryId) {
    const category = await db.category.findUnique({
      where: { id: input.categoryId },
      select: { id: true },
    });
    if (!category) {
      throw new NotFoundError("Category", input.categoryId);
    }
  }

  return db.product.update({
    where: { id: input.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.categoryId !== undefined
        ? { categoryId: input.categoryId }
        : {}),
      ...(input.brand !== undefined ? { brand: input.brand } : {}),
      ...(input.isFeatured !== undefined
        ? { isFeatured: input.isFeatured }
        : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
}

export async function upsertProductVariant(
  rawInput: UpsertProductVariantInput,
  db: DbClient = prisma,
) {
  const input = parseInput(upsertProductVariantSchema, rawInput);

  const product = await db.product.findUnique({
    where: { id: input.productId },
    select: { id: true },
  });
  if (!product) {
    throw new NotFoundError("Product", input.productId);
  }

  const existingBySku = await db.productVariant.findUnique({
    where: { sku: input.sku },
    select: { id: true, productId: true },
  });
  if (existingBySku && existingBySku.productId !== input.productId) {
    throw new ConflictError(
      `SKU "${input.sku}" already belongs to another product (${existingBySku.productId}).`,
    );
  }

  return db.productVariant.upsert({
    where: { sku: input.sku },
    update: {
      size: input.size ?? null,
      color: input.color ?? null,
      priceInPaise: input.priceInPaise,
      compareAtPriceInPaise: input.compareAtPriceInPaise ?? null,
      stockQuantity: input.stockQuantity,
      isActive: input.isActive,
    },
    create: {
      productId: input.productId,
      sku: input.sku,
      size: input.size ?? null,
      color: input.color ?? null,
      priceInPaise: input.priceInPaise,
      compareAtPriceInPaise: input.compareAtPriceInPaise ?? null,
      stockQuantity: input.stockQuantity,
      isActive: input.isActive,
    },
  });
}

export async function updateVariantStock(
  rawInput: UpdateVariantStockInput,
  db: DbClient = prisma,
) {
  const input = parseInput(updateVariantStockSchema, rawInput);

  const existing = await db.productVariant.findUnique({
    where: { id: input.variantId },
    select: { id: true },
  });
  if (!existing) {
    throw new NotFoundError("ProductVariant", input.variantId);
  }

  return db.productVariant.update({
    where: { id: input.variantId },
    data: {
      stockQuantity: input.stockQuantity,
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
}

export async function addProductImage(
  rawInput: AddProductImageInput,
  db: DbClient = prisma,
) {
  const input = parseInput(addProductImageSchema, rawInput);

  const product = await db.product.findUnique({
    where: { id: input.productId },
    select: { id: true },
  });
  if (!product) {
    throw new NotFoundError("Product", input.productId);
  }

  return db.productImage.create({
    data: {
      productId: input.productId,
      url: input.url,
      altText: input.altText ?? null,
      sortOrder: input.sortOrder,
    },
  });
}

export async function removeProductImage(
  rawInput: RemoveProductImageInput,
  db: DbClient = prisma,
): Promise<void> {
  const input = parseInput(removeProductImageSchema, rawInput);
  const deleted = await db.productImage.deleteMany({
    where: { id: input.imageId },
  });
  if (deleted.count === 0) {
    throw new NotFoundError("ProductImage", input.imageId);
  }
}

export async function upsertCoupon(
  rawInput: UpsertCouponInput,
  db: DbClient = prisma,
) {
  const input = parseInput(upsertCouponSchema, rawInput);

  return db.coupon.upsert({
    where: { code: input.code },
    update: {
      discountType: input.discountType as DiscountType,
      discountValue: input.discountValue,
      minOrderInPaise: input.minOrderInPaise,
      maxUses: input.maxUses ?? null,
      expiresAt: input.expiresAt ?? null,
      isActive: input.isActive,
    },
    create: {
      code: input.code,
      discountType: input.discountType as DiscountType,
      discountValue: input.discountValue,
      minOrderInPaise: input.minOrderInPaise,
      maxUses: input.maxUses ?? null,
      usedCount: 0,
      expiresAt: input.expiresAt ?? null,
      isActive: input.isActive,
    },
  });
}

export async function updateOrderStatus(
  rawInput: UpdateOrderStatusInput,
  db: DbWithTransaction = prisma,
): Promise<OrderDetail> {
  const input = parseInput(updateOrderStatusSchema, rawInput);

  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      include: {
        items: {
          orderBy: { variantId: "asc" },
        },
        payments: true,
      },
    });

    if (!order) {
      throw new NotFoundError("Order", input.orderId);
    }

    const targetStatus = input.status as OrderStatus;
    const allowedTargets = ALLOWED_ORDER_TRANSITIONS[order.status];
    if (!allowedTargets.includes(targetStatus)) {
      throw new InvalidOrderTransitionError(
        order.id,
        order.status,
        targetStatus,
      );
    }

    const guardedUpdate = await tx.order.updateMany({
      where: {
        id: order.id,
        status: order.status,
      },
      data: {
        status: targetStatus,
      },
    });

    if (guardedUpdate.count === 0) {
      throw new ConflictError(
        `Order ${order.id} status was modified concurrently.`,
      );
    }

    if (
      targetStatus === OrderStatus.CANCELLED &&
      input.restoreStockOnCancel
    ) {
      const sortedItems = [...order.items].sort((a, b) =>
        a.variantId.localeCompare(b.variantId),
      );
      for (const item of sortedItems) {
        await tx.productVariant.update({
          where: { id: item.variantId },
          data: {
            stockQuantity: { increment: item.quantity },
          },
        });
      }
    }

    const updatedOrder = await tx.order.findUnique({
      where: { id: order.id },
      include: {
        items: true,
        payments: true,
      },
    });

    if (!updatedOrder) {
      throw new NotFoundError("Order", order.id);
    }

    return mapOrderToDetail(updatedOrder);
  });
}

export async function listAllOrders(
  rawInput: ListAllOrdersInput = {},
  db: DbClient = prisma,
): Promise<PaginatedResult<OrderSummary>> {
  const input = parseInput(listAllOrdersSchema, rawInput);
  const skip = (input.page - 1) * input.pageSize;

  const where: Prisma.OrderWhereInput = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.search
      ? {
          orderNumber: {
            contains: input.search,
            mode: "insensitive",
          },
        }
      : {}),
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
