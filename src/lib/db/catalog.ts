import { z } from "zod";
import { Prisma, prisma } from "../prisma";
import { NotFoundError } from "./errors";
import {
  CategoryWithCount,
  DbClient,
  PaginatedResult,
  ProductDetail,
  ProductListItem,
  paiseSchema,
  parseInput,
  uuidSchema,
} from "./types";

export const listProductsSchema = z
  .object({
    categorySlug: z.string().trim().min(1).optional(),
    categoryId: uuidSchema.optional(),
    includeSubcategories: z.boolean().default(true),
    minPriceInPaise: paiseSchema.optional(),
    maxPriceInPaise: paiseSchema.optional(),
    search: z
      .string()
      .trim()
      .max(200)
      .transform((s) => (s.length > 0 ? s : undefined))
      .optional(),
    featuredOnly: z.boolean().default(false),
    includeInactive: z.boolean().default(false),
    sortBy: z
      .enum(["newest", "price_asc", "price_desc", "featured"])
      .default("newest"),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
  })
  .refine(
    (data) =>
      data.minPriceInPaise === undefined ||
      data.maxPriceInPaise === undefined ||
      data.minPriceInPaise <= data.maxPriceInPaise,
    {
      message: "minPriceInPaise cannot exceed maxPriceInPaise",
      path: ["minPriceInPaise"],
    },
  );

export type ListProductsInput = z.input<typeof listProductsSchema>;

export const getProductBySlugSchema = z.object({
  slug: z.string().trim().min(1, "Product slug is required"),
  includeInactive: z.boolean().default(false),
});

export type GetProductBySlugInput = z.input<typeof getProductBySlugSchema>;

export const listCategoriesSchema = z
  .object({
    parentId: uuidSchema.nullable().optional(),
  })
  .default({});

export type ListCategoriesInput = z.input<typeof listCategoriesSchema>;

function collectDescendantCategoryIds(
  rootId: string,
  allCategories: Array<{ id: string; parentId: string | null }>,
): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const cat of allCategories) {
    if (cat.parentId) {
      const existing = childrenByParent.get(cat.parentId) ?? [];
      existing.push(cat.id);
      childrenByParent.set(cat.parentId, existing);
    }
  }

  const visited = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    const children = childrenByParent.get(current) ?? [];
    for (const childId of children) {
      if (!visited.has(childId)) {
        visited.add(childId);
        queue.push(childId);
      }
    }
  }
  return Array.from(visited);
}

type HydratedProduct = {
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
  images: Array<{
    id: string;
    url: string;
    altText: string | null;
    sortOrder: number;
  }>;
  variants: Array<{
    id: string;
    sku: string;
    size: string | null;
    color: string | null;
    priceInPaise: number;
    compareAtPriceInPaise: number | null;
    stockQuantity: number;
    isActive: boolean;
  }>;
};

function mapProductToListItem(product: HydratedProduct): ProductListItem {
  const prices = product.variants.map((v) => v.priceInPaise);
  const minPriceInPaise = prices.length > 0 ? Math.min(...prices) : null;

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    brand: product.brand,
    isFeatured: product.isFeatured,
    isActive: product.isActive,
    createdAt: product.createdAt,
    category: product.category,
    images: product.images,
    variants: product.variants,
    minPriceInPaise,
  };
}

export async function listProducts(
  rawInput: ListProductsInput = {},
  db: DbClient = prisma,
): Promise<PaginatedResult<ProductListItem>> {
  const input = parseInput(listProductsSchema, rawInput);
  const skip = (input.page - 1) * input.pageSize;

  let categoryIdsFilter: string[] | undefined;
  if (input.categoryId || input.categorySlug) {
    const targetCategory = await db.category.findFirst({
      where: input.categoryId
        ? { id: input.categoryId }
        : { slug: input.categorySlug },
      select: { id: true },
    });

    if (!targetCategory) {
      return {
        items: [],
        totalCount: 0,
        page: input.page,
        pageSize: input.pageSize,
        totalPages: 0,
      };
    }

    if (input.includeSubcategories) {
      const allCategories = await db.category.findMany({
        select: { id: true, parentId: true },
      });
      categoryIdsFilter = collectDescendantCategoryIds(
        targetCategory.id,
        allCategories,
      );
    } else {
      categoryIdsFilter = [targetCategory.id];
    }
  }

  const variantWhere: Prisma.ProductVariantWhereInput = {
    ...(input.includeInactive ? {} : { isActive: true }),
    ...(input.minPriceInPaise !== undefined || input.maxPriceInPaise !== undefined
      ? {
          priceInPaise: {
            ...(input.minPriceInPaise !== undefined
              ? { gte: input.minPriceInPaise }
              : {}),
            ...(input.maxPriceInPaise !== undefined
              ? { lte: input.maxPriceInPaise }
              : {}),
          },
        }
      : {}),
  };

  const where: Prisma.ProductWhereInput = {
    ...(input.includeInactive ? {} : { isActive: true }),
    ...(input.featuredOnly ? { isFeatured: true } : {}),
    ...(categoryIdsFilter ? { categoryId: { in: categoryIdsFilter } } : {}),
    ...(input.minPriceInPaise !== undefined || input.maxPriceInPaise !== undefined
      ? { variants: { some: variantWhere } }
      : {}),
    ...(input.search
      ? {
          OR: [
            { name: { contains: input.search, mode: "insensitive" } },
            { brand: { contains: input.search, mode: "insensitive" } },
            { description: { contains: input.search, mode: "insensitive" } },
            {
              variants: {
                some: {
                  sku: { contains: input.search, mode: "insensitive" },
                },
              },
            },
          ],
        }
      : {}),
  };

  const productInclude = {
    category: {
      select: { id: true, name: true, slug: true },
    },
    images: {
      orderBy: { sortOrder: "asc" as const },
      select: { id: true, url: true, altText: true, sortOrder: true },
    },
    variants: {
      where: Object.keys(variantWhere).length > 0 ? variantWhere : undefined,
      orderBy: { priceInPaise: "asc" as const },
      select: {
        id: true,
        sku: true,
        size: true,
        color: true,
        priceInPaise: true,
        compareAtPriceInPaise: true,
        stockQuantity: true,
        isActive: true,
      },
    },
  };

  const totalCount = await db.product.count({ where });
  if (totalCount === 0) {
    return {
      items: [],
      totalCount: 0,
      page: input.page,
      pageSize: input.pageSize,
      totalPages: 0,
    };
  }

  const totalPages = Math.ceil(totalCount / input.pageSize);
  let products: HydratedProduct[];

  if (input.sortBy === "price_asc" || input.sortBy === "price_desc") {
    const matchingProducts = await db.product.findMany({
      where,
      select: { id: true },
    });
    const matchingIds = matchingProducts.map((p) => p.id);

    const groupedPrices = await db.productVariant.groupBy({
      by: ["productId"],
      where: {
        productId: { in: matchingIds },
        ...variantWhere,
      },
      _min: { priceInPaise: true },
      orderBy: {
        _min: {
          priceInPaise: input.sortBy === "price_asc" ? "asc" : "desc",
        },
      },
    });

    const orderedIds = groupedPrices.map((g) => g.productId);
    const rankedSet = new Set(orderedIds);
    for (const id of matchingIds) {
      if (!rankedSet.has(id)) {
        orderedIds.push(id);
      }
    }

    const pageIds = orderedIds.slice(skip, skip + input.pageSize);
    if (pageIds.length === 0) {
      return {
        items: [],
        totalCount,
        page: input.page,
        pageSize: input.pageSize,
        totalPages,
      };
    }

    const hydrated = await db.product.findMany({
      where: { id: { in: pageIds } },
      include: productInclude,
    });

    const byId = new Map(hydrated.map((p) => [p.id, p]));
    products = pageIds
      .map((id) => byId.get(id))
      .filter((p): p is (typeof hydrated)[number] => p !== undefined);
  } else {
    const orderBy: Prisma.ProductOrderByWithRelationInput[] =
      input.sortBy === "featured"
        ? [{ isFeatured: "desc" }, { createdAt: "desc" }]
        : [{ createdAt: "desc" }];

    products = await db.product.findMany({
      where,
      orderBy,
      skip,
      take: input.pageSize,
      include: productInclude,
    });
  }

  return {
    items: products.map(mapProductToListItem),
    totalCount,
    page: input.page,
    pageSize: input.pageSize,
    totalPages,
  };
}

export async function getProductBySlug(
  rawInput: GetProductBySlugInput,
  db: DbClient = prisma,
): Promise<ProductDetail> {
  const input = parseInput(getProductBySlugSchema, rawInput);

  const product = await db.product.findUnique({
    where: { slug: input.slug },
    include: {
      category: {
        select: { id: true, name: true, slug: true },
      },
      images: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, url: true, altText: true, sortOrder: true },
      },
      variants: {
        where: input.includeInactive ? undefined : { isActive: true },
        orderBy: { priceInPaise: "asc" },
        select: {
          id: true,
          sku: true,
          size: true,
          color: true,
          priceInPaise: true,
          compareAtPriceInPaise: true,
          stockQuantity: true,
          isActive: true,
        },
      },
    },
  });

  if (!product || (!input.includeInactive && !product.isActive)) {
    throw new NotFoundError("Product", input.slug);
  }

  const reviewStats = await db.review.aggregate({
    where: { productId: product.id },
    _avg: { rating: true },
    _count: { _all: true },
  });

  return {
    ...mapProductToListItem(product),
    reviewsSummary: {
      averageRating:
        reviewStats._avg.rating !== null
          ? Math.round(reviewStats._avg.rating * 10) / 10
          : null,
      reviewCount: reviewStats._count._all,
    },
  };
}

export async function listCategories(
  rawInput: ListCategoriesInput = {},
  db: DbClient = prisma,
): Promise<CategoryWithCount[]> {
  const input = parseInput(listCategoriesSchema, rawInput);

  const categories = await db.category.findMany({
    where:
      input.parentId !== undefined ? { parentId: input.parentId } : undefined,
    orderBy: { name: "asc" },
    include: {
      _count: {
        select: {
          products: {
            where: { isActive: true },
          },
        },
      },
    },
  });

  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    imageUrl: category.imageUrl,
    parentId: category.parentId,
    productCount: category._count.products,
  }));
}
