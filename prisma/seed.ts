import "dotenv/config";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  PrismaClient,
  UserRole,
  DiscountType,
} from "../src/generated/prisma/client";

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL || "";

const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const IDS = {
  users: {
    admin: "10000000-0000-4000-8000-000000000001",
    aarav: "10000000-0000-4000-8000-000000000002",
    priya: "10000000-0000-4000-8000-000000000003",
  },
  addresses: {
    aaravHome: "20000000-0000-4000-8000-000000000001",
    aaravWork: "20000000-0000-4000-8000-000000000002",
    priyaHome: "20000000-0000-4000-8000-000000000003",
  },
  categories: {
    electronics: "30000000-0000-4000-8000-000000000001",
    audio: "30000000-0000-4000-8000-000000000002",
    apparel: "30000000-0000-4000-8000-000000000003",
    homeLiving: "30000000-0000-4000-8000-000000000004",
  },
} as const;

interface SeedProductSpec {
  id: string;
  name: string;
  slug: string;
  description: string;
  categoryId: string;
  brand: string;
  isFeatured: boolean;
  images: Array<{
    id: string;
    url: string;
    altText: string;
    sortOrder: number;
  }>;
  variants: Array<{
    sku: string;
    size: string | null;
    color: string | null;
    priceInPaise: number;
    compareAtPriceInPaise: number | null;
    stockQuantity: number;
  }>;
}

const PRODUCTS: SeedProductSpec[] = [
  {
    id: "40000000-0000-4000-8000-000000000001",
    name: "ShopCart Mechanical Keyboard Pro",
    slug: "shopcart-mechanical-keyboard-pro",
    description:
      "75% hot-swappable wireless mechanical keyboard with gasket mount, PBT keycaps, and multi-device Bluetooth 5.3.",
    categoryId: IDS.categories.electronics,
    brand: "KeyCraft India",
    isFeatured: true,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000001",
        url: "https://cdn.shopcart.example/products/mechanical-keyboard-1.jpg",
        altText: "ShopCart Mechanical Keyboard Pro top view",
        sortOrder: 0,
      },
      {
        id: "50000000-0000-4000-8000-000000000002",
        url: "https://cdn.shopcart.example/products/mechanical-keyboard-2.jpg",
        altText: "ShopCart Mechanical Keyboard Pro side profile",
        sortOrder: 1,
      },
    ],
    variants: [
      {
        sku: "SC-KB75-CHR-TAC",
        size: "75% Layout",
        color: "Charcoal",
        priceInPaise: 549900,
        compareAtPriceInPaise: 699900,
        stockQuantity: 25,
      },
      {
        sku: "SC-KB75-SLV-LIN",
        size: "75% Layout",
        color: "Mist Silver",
        priceInPaise: 569900,
        compareAtPriceInPaise: 699900,
        stockQuantity: 15,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000002",
    name: "65W GaN Fast USB-C Charger",
    slug: "65w-gan-fast-usb-c-charger",
    description:
      "Compact 3-port Gallium Nitride charger with BIS certification, foldable Indian pins, and USB-PD PPS fast charging.",
    categoryId: IDS.categories.electronics,
    brand: "VoltEdge",
    isFeatured: false,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000003",
        url: "https://cdn.shopcart.example/products/gan-charger-1.jpg",
        altText: "65W GaN Fast USB-C Charger",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        sku: "SC-GAN65-BLK",
        size: "65W 3-Port",
        color: "Matte Black",
        priceInPaise: 249900,
        compareAtPriceInPaise: 329900,
        stockQuantity: 60,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000003",
    name: "USB-C 7-in-1 Aluminum Hub",
    slug: "usb-c-7-in-1-aluminum-hub",
    description:
      "4K60 HDMI, 100W PD pass-through, Gigabit Ethernet, SD/microSD card reader, and dual USB-A 3.2 ports.",
    categoryId: IDS.categories.electronics,
    brand: "VoltEdge",
    isFeatured: false,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000004",
        url: "https://cdn.shopcart.example/products/usbc-hub-1.jpg",
        altText: "USB-C 7-in-1 Aluminum Hub",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        sku: "SC-HUB7-GRY",
        size: "Standard",
        color: "Space Grey",
        priceInPaise: 299900,
        compareAtPriceInPaise: 399900,
        stockQuantity: 40,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000004",
    name: "Aura ANC Wireless Headphones",
    slug: "aura-anc-wireless-headphones",
    description:
      "Hybrid Active Noise Cancellation up to 42dB, 50-hour battery life, memory foam earcups, and multipoint pairing.",
    categoryId: IDS.categories.audio,
    brand: "SoundVibe",
    isFeatured: true,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000005",
        url: "https://cdn.shopcart.example/products/aura-headphones-1.jpg",
        altText: "Aura ANC Wireless Headphones front",
        sortOrder: 0,
      },
      {
        id: "50000000-0000-4000-8000-000000000006",
        url: "https://cdn.shopcart.example/products/aura-headphones-2.jpg",
        altText: "Aura ANC Wireless Headphones case",
        sortOrder: 1,
      },
    ],
    variants: [
      {
        sku: "SC-AURA-OBS",
        size: "Over-Ear",
        color: "Obsidian",
        priceInPaise: 799900,
        compareAtPriceInPaise: 999900,
        stockQuantity: 30,
      },
      {
        sku: "SC-AURA-SND",
        size: "Over-Ear",
        color: "Warm Sand",
        priceInPaise: 799900,
        compareAtPriceInPaise: 999900,
        stockQuantity: 18,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000005",
    name: "Pulse True Wireless Earbuds",
    slug: "pulse-true-wireless-earbuds",
    description:
      "IPX5 sweat-resistant earbuds with 11mm dynamic drivers, ENC call clarity, and low-latency gaming mode.",
    categoryId: IDS.categories.audio,
    brand: "SoundVibe",
    isFeatured: false,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000007",
        url: "https://cdn.shopcart.example/products/pulse-earbuds-1.jpg",
        altText: "Pulse True Wireless Earbuds",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        sku: "SC-PULSE-NVY",
        size: "In-Ear",
        color: "Midnight Navy",
        priceInPaise: 249900,
        compareAtPriceInPaise: 349900,
        stockQuantity: 50,
      },
      {
        sku: "SC-PULSE-WHT",
        size: "In-Ear",
        color: "Pearl White",
        priceInPaise: 249900,
        compareAtPriceInPaise: 349900,
        stockQuantity: 45,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000006",
    name: "Supima Cotton Crewneck T-Shirt",
    slug: "supima-cotton-crewneck-tshirt",
    description:
      "220 GSM combed Supima cotton jersey tee with pre-shrunk finish and reinforced ribbed collar.",
    categoryId: IDS.categories.apparel,
    brand: "Loom & Thread",
    isFeatured: true,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000008",
        url: "https://cdn.shopcart.example/products/supima-tee-1.jpg",
        altText: "Supima Cotton Crewneck T-Shirt",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        sku: "SC-TEE-BLK-M",
        size: "M",
        color: "Jet Black",
        priceInPaise: 99900,
        compareAtPriceInPaise: 129900,
        stockQuantity: 80,
      },
      {
        sku: "SC-TEE-OLV-L",
        size: "L",
        color: "Olive Green",
        priceInPaise: 99900,
        compareAtPriceInPaise: 129900,
        stockQuantity: 65,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000007",
    name: "Relaxed Linen Blend Overshirt",
    slug: "relaxed-linen-blend-overshirt",
    description:
      "Breathable 55% linen / 45% organic cotton overshirt designed for humid Indian summers and smart-casual layering.",
    categoryId: IDS.categories.apparel,
    brand: "Loom & Thread",
    isFeatured: false,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000009",
        url: "https://cdn.shopcart.example/products/linen-overshirt-1.jpg",
        altText: "Relaxed Linen Blend Overshirt",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        sku: "SC-OS-OAT-M",
        size: "M",
        color: "Oatmeal",
        priceInPaise: 249900,
        compareAtPriceInPaise: 299900,
        stockQuantity: 35,
      },
      {
        sku: "SC-OS-IND-L",
        size: "L",
        color: "Indigo",
        priceInPaise: 249900,
        compareAtPriceInPaise: 299900,
        stockQuantity: 28,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000008",
    name: "Everyday Chino Trousers",
    slug: "everyday-chino-trousers",
    description:
      "4-way stretch cotton twill chinos with hidden zip coin pocket and tailored tapered fit.",
    categoryId: IDS.categories.apparel,
    brand: "Loom & Thread",
    isFeatured: false,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000010",
        url: "https://cdn.shopcart.example/products/chino-trousers-1.jpg",
        altText: "Everyday Chino Trousers",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        sku: "SC-CHN-KHK-32",
        size: "32",
        color: "Khaki",
        priceInPaise: 219900,
        compareAtPriceInPaise: 279900,
        stockQuantity: 42,
      },
      {
        sku: "SC-CHN-NVY-34",
        size: "34",
        color: "Navy",
        priceInPaise: 219900,
        compareAtPriceInPaise: 279900,
        stockQuantity: 30,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000009",
    name: "Artisan Stoneware Pour-Over Set",
    slug: "artisan-stoneware-pour-over-set",
    description:
      "Hand-glazed ceramic coffee dripper and matching 450ml carafe crafted for slow morning brews.",
    categoryId: IDS.categories.homeLiving,
    brand: "Mitti Studio",
    isFeatured: true,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000011",
        url: "https://cdn.shopcart.example/products/stoneware-pourover-1.jpg",
        altText: "Artisan Stoneware Pour-Over Set",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        sku: "SC-POUR-TER",
        size: "450ml",
        color: "Terracotta Speckle",
        priceInPaise: 189900,
        compareAtPriceInPaise: 229900,
        stockQuantity: 22,
      },
    ],
  },
  {
    id: "40000000-0000-4000-8000-000000000010",
    name: "Warm Brass LED Desk Lamp",
    slug: "warm-brass-led-desk-lamp",
    description:
      "Stepless dimming 3000K-5000K architect desk lamp with weighted base and glare-free diffuser.",
    categoryId: IDS.categories.homeLiving,
    brand: "Mitti Studio",
    isFeatured: false,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000012",
        url: "https://cdn.shopcart.example/products/brass-desk-lamp-1.jpg",
        altText: "Warm Brass LED Desk Lamp",
        sortOrder: 0,
      },
    ],
    variants: [
      {
        sku: "SC-LAMP-BRS",
        size: "Standard",
        color: "Brushed Brass",
        priceInPaise: 349900,
        compareAtPriceInPaise: 429900,
        stockQuantity: 16,
      },
    ],
  },
];

async function main() {
  // 1. Seed Users (1 ADMIN + 2 CUSTOMER)
  await prisma.user.upsert({
    where: { email: "admin@shopcart.in" },
    update: {
      name: "ShopCart Admin",
      phone: "+919800000001",
      role: UserRole.ADMIN,
    },
    create: {
      id: IDS.users.admin,
      email: "admin@shopcart.in",
      name: "ShopCart Admin",
      phone: "+919800000001",
      role: UserRole.ADMIN,
    },
  });

  const aarav = await prisma.user.upsert({
    where: { email: "aarav.sharma@example.in" },
    update: {
      name: "Aarav Sharma",
      phone: "+919811112222",
      role: UserRole.CUSTOMER,
    },
    create: {
      id: IDS.users.aarav,
      email: "aarav.sharma@example.in",
      name: "Aarav Sharma",
      phone: "+919811112222",
      role: UserRole.CUSTOMER,
    },
  });

  const priya = await prisma.user.upsert({
    where: { email: "priya.nair@example.in" },
    update: {
      name: "Priya Nair",
      phone: "+919822223333",
      role: UserRole.CUSTOMER,
    },
    create: {
      id: IDS.users.priya,
      email: "priya.nair@example.in",
      name: "Priya Nair",
      phone: "+919822223333",
      role: UserRole.CUSTOMER,
    },
  });

  // 2. Seed Indian Addresses for customers
  await prisma.address.upsert({
    where: { id: IDS.addresses.aaravHome },
    update: {
      userId: aarav.id,
      fullName: "Aarav Sharma",
      phone: "+919811112222",
      line1: "42 Indiranagar 100 Feet Road",
      line2: "Near Metro Station",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560038",
      country: "IN",
      isDefault: true,
    },
    create: {
      id: IDS.addresses.aaravHome,
      userId: aarav.id,
      fullName: "Aarav Sharma",
      phone: "+919811112222",
      line1: "42 Indiranagar 100 Feet Road",
      line2: "Near Metro Station",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560038",
      country: "IN",
      isDefault: true,
    },
  });

  await prisma.address.upsert({
    where: { id: IDS.addresses.aaravWork },
    update: {
      userId: aarav.id,
      fullName: "Aarav Sharma",
      phone: "+919811112222",
      line1: "Tower B, Prestige Tech Park, Outer Ring Road",
      line2: "Marathahalli",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560103",
      country: "IN",
      isDefault: false,
    },
    create: {
      id: IDS.addresses.aaravWork,
      userId: aarav.id,
      fullName: "Aarav Sharma",
      phone: "+919811112222",
      line1: "Tower B, Prestige Tech Park, Outer Ring Road",
      line2: "Marathahalli",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560103",
      country: "IN",
      isDefault: false,
    },
  });

  await prisma.address.upsert({
    where: { id: IDS.addresses.priyaHome },
    update: {
      userId: priya.id,
      fullName: "Priya Nair",
      phone: "+919822223333",
      line1: "18 Marine Drive, Ernakulam",
      line2: "Flat 6C, Harbour View",
      city: "Kochi",
      state: "Kerala",
      postalCode: "682031",
      country: "IN",
      isDefault: true,
    },
    create: {
      id: IDS.addresses.priyaHome,
      userId: priya.id,
      fullName: "Priya Nair",
      phone: "+919822223333",
      line1: "18 Marine Drive, Ernakulam",
      line2: "Flat 6C, Harbour View",
      city: "Kochi",
      state: "Kerala",
      postalCode: "682031",
      country: "IN",
      isDefault: true,
    },
  });

  // 3. Seed 4 Categories (with Electronics -> Audio & Wearables hierarchy)
  const electronics = await prisma.category.upsert({
    where: { slug: "electronics" },
    update: {
      name: "Electronics",
      description: "Keyboards, chargers, hubs, and everyday desk tech.",
      imageUrl: "https://cdn.shopcart.example/categories/electronics.jpg",
      parentId: null,
    },
    create: {
      id: IDS.categories.electronics,
      name: "Electronics",
      slug: "electronics",
      description: "Keyboards, chargers, hubs, and everyday desk tech.",
      imageUrl: "https://cdn.shopcart.example/categories/electronics.jpg",
      parentId: null,
    },
  });

  await prisma.category.upsert({
    where: { slug: "audio-wearables" },
    update: {
      name: "Audio & Wearables",
      description: "Wireless headphones, true wireless earbuds, and personal audio.",
      imageUrl: "https://cdn.shopcart.example/categories/audio.jpg",
      parentId: electronics.id,
    },
    create: {
      id: IDS.categories.audio,
      name: "Audio & Wearables",
      slug: "audio-wearables",
      description: "Wireless headphones, true wireless earbuds, and personal audio.",
      imageUrl: "https://cdn.shopcart.example/categories/audio.jpg",
      parentId: electronics.id,
    },
  });

  await prisma.category.upsert({
    where: { slug: "apparel" },
    update: {
      name: "Apparel",
      description: "Breathable everyday essentials tailored in natural fabrics.",
      imageUrl: "https://cdn.shopcart.example/categories/apparel.jpg",
      parentId: null,
    },
    create: {
      id: IDS.categories.apparel,
      name: "Apparel",
      slug: "apparel",
      description: "Breathable everyday essentials tailored in natural fabrics.",
      imageUrl: "https://cdn.shopcart.example/categories/apparel.jpg",
      parentId: null,
    },
  });

  await prisma.category.upsert({
    where: { slug: "home-living" },
    update: {
      name: "Home & Living",
      description: "Ceramic tableware, lighting, and mindful home accents.",
      imageUrl: "https://cdn.shopcart.example/categories/home-living.jpg",
      parentId: null,
    },
    create: {
      id: IDS.categories.homeLiving,
      name: "Home & Living",
      slug: "home-living",
      description: "Ceramic tableware, lighting, and mindful home accents.",
      imageUrl: "https://cdn.shopcart.example/categories/home-living.jpg",
      parentId: null,
    },
  });

  // 4. Seed 10 Products with ProductImages & ProductVariants (all prices in integer paise)
  for (const spec of PRODUCTS) {
    const product = await prisma.product.upsert({
      where: { slug: spec.slug },
      update: {
        name: spec.name,
        description: spec.description,
        categoryId: spec.categoryId,
        brand: spec.brand,
        isFeatured: spec.isFeatured,
        isActive: true,
      },
      create: {
        id: spec.id,
        name: spec.name,
        slug: spec.slug,
        description: spec.description,
        categoryId: spec.categoryId,
        brand: spec.brand,
        isFeatured: spec.isFeatured,
        isActive: true,
      },
    });

    for (const img of spec.images) {
      await prisma.productImage.upsert({
        where: { id: img.id },
        update: {
          productId: product.id,
          url: img.url,
          altText: img.altText,
          sortOrder: img.sortOrder,
        },
        create: {
          id: img.id,
          productId: product.id,
          url: img.url,
          altText: img.altText,
          sortOrder: img.sortOrder,
        },
      });
    }

    for (const variant of spec.variants) {
      await prisma.productVariant.upsert({
        where: { sku: variant.sku },
        update: {
          productId: product.id,
          size: variant.size,
          color: variant.color,
          priceInPaise: variant.priceInPaise,
          compareAtPriceInPaise: variant.compareAtPriceInPaise,
          stockQuantity: variant.stockQuantity,
          isActive: true,
        },
        create: {
          productId: product.id,
          sku: variant.sku,
          size: variant.size,
          color: variant.color,
          priceInPaise: variant.priceInPaise,
          compareAtPriceInPaise: variant.compareAtPriceInPaise,
          stockQuantity: variant.stockQuantity,
          isActive: true,
        },
      });
    }
  }

  // 5. Seed 2 Active Coupons (WELCOME10 & FLAT200)
  await prisma.coupon.upsert({
    where: { code: "WELCOME10" },
    update: {
      discountType: DiscountType.PERCENTAGE,
      discountValue: 10,
      minOrderInPaise: 50000,
      maxUses: 1000,
      isActive: true,
      expiresAt: new Date("2027-12-31T23:59:59.000Z"),
    },
    create: {
      code: "WELCOME10",
      discountType: DiscountType.PERCENTAGE,
      discountValue: 10,
      minOrderInPaise: 50000,
      maxUses: 1000,
      usedCount: 0,
      isActive: true,
      expiresAt: new Date("2027-12-31T23:59:59.000Z"),
    },
  });

  await prisma.coupon.upsert({
    where: { code: "FLAT200" },
    update: {
      discountType: DiscountType.FIXED,
      discountValue: 20000,
      minOrderInPaise: 99900,
      maxUses: 500,
      isActive: true,
      expiresAt: new Date("2027-12-31T23:59:59.000Z"),
    },
    create: {
      code: "FLAT200",
      discountType: DiscountType.FIXED,
      discountValue: 20000,
      minOrderInPaise: 99900,
      maxUses: 500,
      usedCount: 0,
      isActive: true,
      expiresAt: new Date("2027-12-31T23:59:59.000Z"),
    },
  });

  console.log("ShopCart seed completed: 3 users, 3 addresses, 4 categories, 10 products, 2 coupons.");
}

main()
  .catch((error) => {
    console.error("ShopCart seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
