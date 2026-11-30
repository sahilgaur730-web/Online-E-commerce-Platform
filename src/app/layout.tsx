import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ShopCart — Modern Single-Vendor E-Commerce",
  description: "ShopCart storefront built with Next.js App Router, Prisma ORM, and Supabase PostgreSQL.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-neutral-50 text-neutral-900 antialiased">
        {children}
      </body>
    </html>
  );
}
