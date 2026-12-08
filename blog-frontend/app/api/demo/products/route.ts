/**
 * ============================================================
 * HOW TO USE withApiMonitoring ON ANY API ENDPOINT
 * ============================================================
 *
 * Step 1: Import withApiMonitoring
 * Step 2: Wrap your handler with it
 * Step 3: Use operations.measure() around any slow operation
 *
 * That's it. The agent automatically handles:
 *   ✅ Request logging (IP, country, platform, browser)
 *   ✅ Duplicate detection
 *   ✅ Operation timing breakdown
 *   ✅ Server crash capture (errorType + errorMessage)
 *   ✅ Health analysis (healthy / warning / critical)
 *   ✅ Auto-investigation when errors accumulate
 *   ✅ AI diagnosis via Manus
 *
 * You NEVER need to write:
 *   - try/catch for monitoring
 *   - IP detection code
 *   - Error logging
 *   - Health checks
 *   - Investigation triggers
 *
 * Just wrap + measure. Everything else is automatic.
 * ============================================================
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Simulated DB — in a real app this would be your actual database
const PRODUCTS = [
  { id: 1, name: "iPhone 16 Pro",   price: 999,  stock: 50  },
  { id: 2, name: "MacBook Pro M4",  price: 1999, stock: 20  },
  { id: 3, name: "AirPods Pro",     price: 249,  stock: 100 },
  { id: 4, name: "iPad Air",        price: 599,  stock: 35  },
];

// ─────────────────────────────────────────────────────────────
// GET /api/demo/products
//
// Just ONE line added: withApiMonitoring(async (request, _ctx, operations) => {
// Everything inside is your normal business logic.
// ─────────────────────────────────────────────────────────────

export const GET = withApiMonitoring(async (request, _ctx, operations) => {

  // ── Your normal business logic ─────────────────────────────

  const url   = new URL(request.url);
  const id    = url.searchParams.get("id");
  const crash = url.searchParams.get("crash"); // for demo only

  // operations.measure() wraps any operation you want timed.
  // Name it descriptively — it shows in the investigation detail.
  const products = await operations!.measure("db.products.fetchAll", async () => {
    // Simulate DB query time
    await new Promise((r) => setTimeout(r, 60));
    return PRODUCTS;
  });

  // Filter by ID if provided
  if (id) {
    const product = await operations!.measure("db.products.findById", async () => {
      await new Promise((r) => setTimeout(r, 20));
      return products.find((p) => p.id === Number(id));
    });

    if (!product) {
      return NextResponse.json(
        { success: false, message: `Product ${id} not found.` },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true, product });
  }

  // ── Crash demo — shows server error capture ─────────────────
  // In a REAL app, this would be a genuine DB error or null dereference.
  // withApiMonitoring catches it, stores errorType + errorMessage,
  // and triggers AI investigation automatically.
  if (crash === "true") {
    await operations!.measure("db.products.updateStock", async () => {
      await new Promise((r) => setTimeout(r, 40));
      // Simulates: accessing undefined property (common real-world bug)
      const item = null as unknown as { stock: number };
      return item.stock - 1; // throws TypeError: Cannot read properties of null
    });
  }

  return NextResponse.json({
    success: true,
    total: products.length,
    products,
  });
});


// ─────────────────────────────────────────────────────────────
// POST /api/demo/products
//
// Same pattern — wrap with withApiMonitoring, done.
// ─────────────────────────────────────────────────────────────

export const POST = withApiMonitoring(async (request, _ctx, operations) => {

  const body = await operations!.measure("request.parseBody", async () => {
    return request.json() as Promise<{ name?: string; price?: number }>;
  });

  if (!body.name || !body.price) {
    return NextResponse.json(
      { success: false, message: "name and price are required." },
      { status: 400 },
    );
  }

  const saved = await operations!.measure("db.products.insert", async () => {
    await new Promise((r) => setTimeout(r, 80));
    return { id: Date.now(), name: body.name, price: body.price, stock: 0 };
  });

  return NextResponse.json({ success: true, product: saved }, { status: 201 });
});
