/**
 * Demo API: Posts Service
 *
 * Simulates a real blog posts API with database queries,
 * cache lookups, and content processing — the kinds of operations
 * that commonly cause performance bottlenecks in production.
 *
 * Monitored by the AI agent via withApiMonitoring.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import { authorizeAdminApi } from "@/auth/guards";

const POSTS = [
  { id: "1", title: "Getting Started with Next.js 16", views: 12400, category: "tutorial" },
  { id: "2", title: "Advanced TypeScript Patterns", views: 8200, category: "advanced" },
  { id: "3", title: "Building AI-Powered Apps", views: 31000, category: "ai" },
  { id: "4", title: "Database Performance Tips", views: 5600, category: "database" },
  { id: "5", title: "CSS Grid vs Flexbox in 2026", views: 9800, category: "css" },
];

async function simulateDbQuery(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateCacheCheck(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateContentProcessing(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

export const GET = withApiMonitoring(async (request, _ctx, operations) => {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  const url = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";

  try {
    if (scenario === "slow") {
      // Simulate a slow database query — no index on views column
      const posts = await operations!.measure("db.posts.findAll", async () => {
        await simulateDbQuery(1800);
        return POSTS;
      });

      const enriched = await operations!.measure("content.enrich", async () => {
        await simulateContentProcessing(900);
        return posts.map((p) => ({ ...p, excerpt: `Read more about ${p.title}...` }));
      });

      return NextResponse.json({ success: true, posts: enriched, total: enriched.length });
    }

    if (scenario === "failure") {
      await operations!.measure("db.posts.findAll", async () => {
        await simulateDbQuery(200);
      });

      return NextResponse.json(
        { success: false, message: "Database connection pool exhausted. Retry after backoff." },
        { status: 503 },
      );
    }

    if (scenario === "cache-miss") {
      await operations!.measure("cache.lookup", async () => {
        await simulateCacheCheck(50);
      });

      const posts = await operations!.measure("db.posts.findAll", async () => {
        await simulateDbQuery(1200);
        return POSTS;
      });

      await operations!.measure("cache.write", async () => {
        await simulateCacheCheck(80);
      });

      return NextResponse.json({ success: true, posts, total: posts.length, cacheHit: false });
    }

    // Normal — cache hit
    const posts = await operations!.measure("cache.lookup", async () => {
      await simulateCacheCheck(12);
      return POSTS;
    });

    return NextResponse.json({ success: true, posts, total: posts.length, cacheHit: true });
  } catch {
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 });
  }
});
