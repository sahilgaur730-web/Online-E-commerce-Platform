import { z } from "zod";
import { prisma } from "../prisma";
import {
  ConflictError,
  InsufficientStockError,
  NotFoundError,
} from "./errors";
import {
  CartItemView,
  CartSummary,
  DbClient,
  DbWithTransaction,
  computeShippingInPaise,
  nonNegativeIntSchema,
  parseInput,
  positiveIntSchema,
  uuidSchema,
} from "./types";

export const cartOwnerSchema = z
  .object({
    userId: uuidSchema.optional(),
    sessionToken: z.string().trim().min(8).max(255).optional(),
  })
  .refine((data) => Boolean(data.userId || data.sessionToken), {
    message: "Either userId or sessionToken must be provided",
  });

export type CartOwnerInput = z.input<typeof cartOwnerSchema>;

export const addToCartSchema = cartOwnerSchema.and(
  z.object({
    variantId: uuidSchema,
    quantity: positiveIntSchema.default(1),
  }),
);

export type AddToCartInput = z.input<typeof addToCartSchema>;

export const updateCartItemQuantitySchema = cartOwnerSchema.and(
  z.object({
    variantId: uuidSchema,
    quantity: nonNegativeIntSchema,
  }),
);

export type UpdateCartItemQuantityInput = z.input<
  typeof updateCartItemQuantitySchema
>;

export const removeCartItemSchema = cartOwnerSchema.and(
  z.object({
    variantId: uuidSchema,
  }),
);

export type RemoveCartItemInput = z.input<typeof removeCartItemSchema>;

export const mergeGuestCartSchema = z.object({
  userId: uuidSchema,
  sessionToken: z.string().trim().min(8).max(255),
});

export type MergeGuestCartInput = z.input<typeof mergeGuestCartSchema>;

const cartInclude = {
  items: {
    orderBy: { variantId: "asc" as const },
    include: {
      variant: {
        include: {
          product: {
            select: {
              id: true,
              name: true,
              slug: true,
              isActive: true,
              images: {
                orderBy: { sortOrder: "asc" as const },
                take: 1,
                select: { url: true },
              },
            },
          },
        },
      },
    },
  },
};

type HydratedCart = {
  id: string;
  userId: string | null;
  sessionToken: string | null;
  items: Array<{
    id: string;
    variantId: string;
    quantity: number;
    variant: {
      id: string;
      sku: string;
      size: string | null;
      color: string | null;
      priceInPaise: number;
      compareAtPriceInPaise: number | null;
      stockQuantity: number;
      isActive: boolean;
      product: {
        id: string;
        name: string;
        slug: string;
        isActive: boolean;
        images: Array<{ url: string }>;
      };
    };
  }>;
};

function emptyCartSummary(owner: {
  userId?: string;
  sessionToken?: string;
}): CartSummary {
  return {
    cartId: null,
    userId: owner.userId ?? null,
    sessionToken: owner.sessionToken ?? null,
    items: [],
    uniqueItemCount: 0,
    itemCount: 0,
    subtotalInPaise: 0,
    savingsInPaise: 0,
    estimatedShippingInPaise: 0,
    estimatedTotalInPaise: 0,
  };
}

function mapCartToSummary(cart: HydratedCart): CartSummary {
  let itemCount = 0;
  let subtotalInPaise = 0;
  let savingsInPaise = 0;

  const items: CartItemView[] = cart.items.map((item) => {
    const unitPriceInPaise = item.variant.priceInPaise;
    const compareAt = item.variant.compareAtPriceInPaise;
    const lineTotalInPaise = unitPriceInPaise * item.quantity;
    const lineSavingsInPaise =
      compareAt !== null && compareAt > unitPriceInPaise
        ? (compareAt - unitPriceInPaise) * item.quantity
        : 0;

    itemCount += item.quantity;
    subtotalInPaise += lineTotalInPaise;
    savingsInPaise += lineSavingsInPaise;

    return {
      id: item.id,
      variantId: item.variantId,
      quantity: item.quantity,
      sku: item.variant.sku,
      size: item.variant.size,
      color: item.variant.color,
      unitPriceInPaise,
      compareAtPriceInPaise: compareAt,
      lineTotalInPaise,
      stockQuantity: item.variant.stockQuantity,
      isAvailable:
        item.variant.isActive &&
        item.variant.product.isActive &&
        item.variant.stockQuantity >= item.quantity,
      product: {
        id: item.variant.product.id,
        name: item.variant.product.name,
        slug: item.variant.product.slug,
        imageUrl: item.variant.product.images[0]?.url ?? null,
      },
    };
  });

  const estimatedShippingInPaise = computeShippingInPaise(subtotalInPaise);
  const estimatedTotalInPaise = subtotalInPaise + estimatedShippingInPaise;

  return {
    cartId: cart.id,
    userId: cart.userId,
    sessionToken: cart.sessionToken,
    items,
    uniqueItemCount: items.length,
    itemCount,
    subtotalInPaise,
    savingsInPaise,
    estimatedShippingInPaise,
    estimatedTotalInPaise,
  };
}

async function findCartByOwner(
  owner: { userId?: string; sessionToken?: string },
  db: DbClient,
): Promise<HydratedCart | null> {
  if (owner.userId) {
    return db.cart.findUnique({
      where: { userId: owner.userId },
      include: cartInclude,
    });
  }
  return db.cart.findUnique({
    where: { sessionToken: owner.sessionToken },
    include: cartInclude,
  });
}

async function getOrCreateCartRecord(
  owner: { userId?: string; sessionToken?: string },
  db: DbClient,
): Promise<{ id: string }> {
  if (owner.userId) {
    return db.cart.upsert({
      where: { userId: owner.userId },
      update: {},
      create: { userId: owner.userId },
      select: { id: true },
    });
  }
  return db.cart.upsert({
    where: { sessionToken: owner.sessionToken },
    update: {},
    create: { sessionToken: owner.sessionToken },
    select: { id: true },
  });
}

export async function getCart(
  rawOwner: CartOwnerInput,
  db: DbClient = prisma,
): Promise<CartSummary> {
  const owner = parseInput(cartOwnerSchema, rawOwner);
  const cart = await findCartByOwner(owner, db);
  if (!cart) {
    return emptyCartSummary(owner);
  }
  return mapCartToSummary(cart);
}

export async function addToCart(
  rawInput: AddToCartInput,
  db: DbWithTransaction = prisma,
): Promise<CartSummary> {
  const input = parseInput(addToCartSchema, rawInput);

  return db.$transaction(async (tx) => {
    const variant = await tx.productVariant.findUnique({
      where: { id: input.variantId },
      select: {
        id: true,
        sku: true,
        stockQuantity: true,
        isActive: true,
        product: {
          select: { id: true, isActive: true },
        },
      },
    });

    if (!variant) {
      throw new NotFoundError("ProductVariant", input.variantId);
    }

    if (!variant.isActive || !variant.product.isActive) {
      throw new ConflictError("This product variant is currently unavailable.");
    }

    const cart = await getOrCreateCartRecord(input, tx);
    const existingItem = await tx.cartItem.findUnique({
      where: {
        cartId_variantId: {
          cartId: cart.id,
          variantId: input.variantId,
        },
      },
      select: { id: true, quantity: true },
    });

    const nextQuantity = (existingItem?.quantity ?? 0) + input.quantity;
    if (nextQuantity > variant.stockQuantity) {
      throw new InsufficientStockError(
        variant.id,
        nextQuantity,
        variant.stockQuantity,
        variant.sku,
      );
    }

    await tx.cartItem.upsert({
      where: {
        cartId_variantId: {
          cartId: cart.id,
          variantId: input.variantId,
        },
      },
      update: { quantity: nextQuantity },
      create: {
        cartId: cart.id,
        variantId: input.variantId,
        quantity: nextQuantity,
      },
    });

    const hydrated = await tx.cart.findUnique({
      where: { id: cart.id },
      include: cartInclude,
    });

    if (!hydrated) {
      throw new NotFoundError("Cart", cart.id);
    }
    return mapCartToSummary(hydrated);
  });
}

export async function updateCartItemQuantity(
  rawInput: UpdateCartItemQuantityInput,
  db: DbClient = prisma,
): Promise<CartSummary> {
  const input = parseInput(updateCartItemQuantitySchema, rawInput);

  if (input.quantity === 0) {
    return removeCartItem(
      {
        userId: input.userId,
        sessionToken: input.sessionToken,
        variantId: input.variantId,
      },
      db,
    );
  }

  const cart = await findCartByOwner(input, db);
  if (!cart) {
    throw new NotFoundError("Cart");
  }

  const existingItem = cart.items.find((i) => i.variantId === input.variantId);
  if (!existingItem) {
    throw new NotFoundError("CartItem", input.variantId);
  }

  if (!existingItem.variant.isActive || !existingItem.variant.product.isActive) {
    throw new ConflictError("This product variant is currently unavailable.");
  }

  if (input.quantity > existingItem.variant.stockQuantity) {
    throw new InsufficientStockError(
      existingItem.variantId,
      input.quantity,
      existingItem.variant.stockQuantity,
      existingItem.variant.sku,
    );
  }

  await db.cartItem.update({
    where: {
      cartId_variantId: {
        cartId: cart.id,
        variantId: input.variantId,
      },
    },
    data: { quantity: input.quantity },
  });

  const updated = await db.cart.findUnique({
    where: { id: cart.id },
    include: cartInclude,
  });

  if (!updated) {
    return emptyCartSummary(input);
  }
  return mapCartToSummary(updated);
}

export async function removeCartItem(
  rawInput: RemoveCartItemInput,
  db: DbClient = prisma,
): Promise<CartSummary> {
  const input = parseInput(removeCartItemSchema, rawInput);
  const cart = await findCartByOwner(input, db);

  if (!cart) {
    return emptyCartSummary(input);
  }

  await db.cartItem.deleteMany({
    where: {
      cartId: cart.id,
      variantId: input.variantId,
    },
  });

  const updated = await db.cart.findUnique({
    where: { id: cart.id },
    include: cartInclude,
  });

  if (!updated) {
    return emptyCartSummary(input);
  }
  return mapCartToSummary(updated);
}

export async function clearCart(
  rawOwner: CartOwnerInput,
  db: DbClient = prisma,
): Promise<void> {
  const owner = parseInput(cartOwnerSchema, rawOwner);
  const cart = await findCartByOwner(owner, db);
  if (!cart) {
    return;
  }

  await db.cartItem.deleteMany({
    where: { cartId: cart.id },
  });
}

export async function mergeGuestCart(
  rawInput: MergeGuestCartInput,
  db: DbWithTransaction = prisma,
): Promise<CartSummary> {
  const input = parseInput(mergeGuestCartSchema, rawInput);

  return db.$transaction(async (tx) => {
    const guestCart = await tx.cart.findUnique({
      where: { sessionToken: input.sessionToken },
      include: cartInclude,
    });

    if (!guestCart) {
      return getCart({ userId: input.userId }, tx);
    }

    const userCart = await getOrCreateCartRecord({ userId: input.userId }, tx);

    if (guestCart.items.length > 0) {
      const existingUserItems = await tx.cartItem.findMany({
        where: { cartId: userCart.id },
        select: { variantId: true, quantity: true },
      });
      const userQtyMap = new Map(
        existingUserItems.map((item) => [item.variantId, item.quantity]),
      );

      for (const guestItem of guestCart.items) {
        if (
          !guestItem.variant.isActive ||
          !guestItem.variant.product.isActive ||
          guestItem.variant.stockQuantity <= 0
        ) {
          continue;
        }

        const currentUserQty = userQtyMap.get(guestItem.variantId) ?? 0;
        const mergedQty = Math.min(
          guestItem.variant.stockQuantity,
          currentUserQty + guestItem.quantity,
        );

        if (mergedQty > 0) {
          await tx.cartItem.upsert({
            where: {
              cartId_variantId: {
                cartId: userCart.id,
                variantId: guestItem.variantId,
              },
            },
            update: { quantity: mergedQty },
            create: {
              cartId: userCart.id,
              variantId: guestItem.variantId,
              quantity: mergedQty,
            },
          });
        }
      }
    }

    await tx.cart.delete({
      where: { id: guestCart.id },
    });

    const hydrated = await tx.cart.findUnique({
      where: { id: userCart.id },
      include: cartInclude,
    });

    if (!hydrated) {
      return emptyCartSummary({ userId: input.userId });
    }
    return mapCartToSummary(hydrated);
  });
}
