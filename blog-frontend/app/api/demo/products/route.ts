/**
 * Demo API: Products Service
 *
 * Shows how withApiMonitoring works on a realistic API.
 * Just ONE function wrapping your normal business logic.
 *
 * Test URLs:
 *   /api/demo/products               → list all 5 products (normal, 200)
 *   /api/demo/products?id=1          → get product by ID (normal, 200)
 *   /api/demo/products?id=999        → product not found (404 — not a crash)
 *   /api/demo/products?id=1&buy=true → buy product (slow DB update, 200)
 *   /api/demo/products?id=999&buy=true → BUY NULL PRODUCT → server crash (500)
 *   /api/demo/products?overstock=true  → load all orders → memory crash (500)
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── Simulated database ─────────────────────────────────────────────────────
// In a real app this is your actual DB query result

type Product = {
  id: number;
  name: string;
  price: number;
  stock: number;
};

const PRODUCTS: Product[] = [
  { id: 1, name: "iPhone 16 Pro",  price: 999,  stock: 50 },
  { id: 2, name: "MacBook Pro M4", price: 1999, stock: 20 },
  { id: 3, name: "AirPods Pro",    price: 249,  stock: 100 },
  { id: 4, name: "iPad Air",       price: 599,  stock: 35 },
  { id: 5, name: "Apple Watch",    price: 399,  stock: 60 },
];

async function simulateDbFetch(ms: number): Promise<Product[]> {
  await new Promise((r) => setTimeout(r, ms));
  return PRODUCTS;
}

async function simulateDbFindById(id: number, ms: number): Promise<Product | null> {
  await new Promise((r) => setTimeout(r, ms));
  return PRODUCTS.find((p) => p.id === id) ?? null;
}

async function simulateDbUpdate(id: number, ms: number): Promise<Product | null> {
  await new Promise((r) => setTimeout(r, ms));
  const product = PRODUCTS.find((p) => p.id === id);
  if (!product) return null;
  product.stock -= 1;
  return product;
}

// ── Main handler ───────────────────────────────────────────────────────────

export const GET = withApiMonitoring(async (request, _ctx, operations) => {
  const url       = new URL(request.url);
  const id        = url.searchParams.get("id");
  const buy       = url.searchParams.get("buy") === "true";
  const overstock = url.searchParams.get("overstock") === "true";

  // ── Scenario 1: Normal — list all products ───────────────────
  // Hit: /api/demo/products
  // Result: 200, lists all 5 products, duration ~60ms
  if (!id && !overstock) {
    const products = await operations!.measure("db.products.fetchAll", async () => {
      return simulateDbFetch(60);
    });

    return NextResponse.json({
      success: true,
      total: products.length,
      products,
    });
  }

  // ── Scenario 2: Get single product ──────────────────────────
  // Hit: /api/demo/products?id=1    → 200 with product
  // Hit: /api/demo/products?id=999  → 404 "not found" (handled gracefully, NOT a crash)
  if (id && !buy) {
    const product = await operations!.measure("db.products.findById", async () => {
      return simulateDbFindById(Number(id), 30);
    });

    if (!product) {
      // This is a handled 404 — NOT a server crash
      // The agent logs it as a client error, not a server error
      return NextResponse.json(
        { success: false, message: `Product with id=${id} not found.` },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true, product });
  }

  // ── Scenario 3: Buy a product (slow) ────────────────────────
  // Hit: /api/demo/products?id=1&buy=true   → 200, stock updated
  // Hit: /api/demo/products?id=999&buy=true → SERVER CRASH (TypeError)
  //
  // This is the REAL crash scenario:
  // The code tries to update a product that doesn't exist.
  // simulateDbUpdate returns null for id=999.
  // Then it tries to access null.stock → TypeError.
  // withApiMonitoring catches this automatically — no try/catch needed.
  if (id && buy) {
    const updated = await operations!.measure("db.products.decrementStock", async () => {
      return simulateDbUpdate(Number(id), 80);
    });

    // ❌ BUG: missing null check — common real-world mistake
    // If id=999 → updated is null → updated.stock crashes with TypeError
    // In a real app this happens when: product was deleted, wrong ID sent,
    // race condition between check and update, etc.
    const newStock = updated!.stock; // ← crashes if updated is null

    return NextResponse.json({
      success: true,
      message: `Purchased product id=${id}. Stock remaining: ${newStock}`,
      product: updated,
    });
  }

  // ── Scenario 4: Load all orders (memory overload) ────────────
  // Hit: /api/demo/products?overstock=true → SERVER CRASH (RangeError)
  //
  // Simulates: someone writes a query without LIMIT
  // and tries to process 500,000 order records in memory.
  if (overstock) {
    await operations!.measure("db.orders.loadAll", async () => {
      const orders: Record<string, unknown>[] = [];
      for (let i = 0; i < 500_000; i++) {
        orders.push({ orderId: i, productId: (i % 5) + 1, quantity: 1 });
      }
      // Trying to serialize 500k records crashes memory
      throw new RangeError(
        `Out of memory: attempted to process ${orders.length} order records without pagination. ` +
        `Add LIMIT/OFFSET to your query. Never load unbounded result sets.`
      );
    });
  }

  return NextResponse.json({ success: false, message: "Invalid request." }, { status: 400 });
});
