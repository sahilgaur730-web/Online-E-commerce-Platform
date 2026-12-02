# ShopKart Frontend (React 19 + Vite + Tailwind CSS v4)

Responsive multi-role e-commerce web client for Buyers, Sellers, and Administrators.

## Commands

```bash
# Install dependencies
npm ci

# Lint (OxLint)
npm run lint

# Run frontend unit & contract tests
node --test src/test/*.mjs

# Local development server (http://localhost:5173)
npm run dev

# Production bundle build (outputs to dist/)
npm run build
```

## Environment Variables

Copy `.env.example` to `.env` if pointing to a custom backend API URL:

```bash
VITE_API_URL=http://localhost:8080
```
