export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col items-center justify-center px-6 py-16 text-center">
      <span className="rounded-full bg-neutral-200 px-3 py-1 text-xs font-medium uppercase tracking-wider text-neutral-700">
        ShopCart Foundation
      </span>
      <h1 className="mt-4 text-4xl font-bold tracking-tight text-neutral-900 sm:text-5xl">
        ShopCart Database &amp; Service Layer Ready
      </h1>
      <p className="mt-4 max-w-2xl text-base text-neutral-600">
        Backed by Prisma 7, integer-paise currency accounting, atomic checkout transactions, and Supabase Row-Level Security.
      </p>
    </main>
  );
}
