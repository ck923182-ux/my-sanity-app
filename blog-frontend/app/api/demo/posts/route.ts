/**
 * Demo API: Posts Service
 * Public — no auth required. Monitored by the AI agent.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import type { OperationRecorder } from "@/agent/runtime/api-monitor";

const POSTS = [
  { id: "1", title: "Getting Started with Next.js 16", views: 12400, category: "tutorial" },
  { id: "2", title: "Advanced TypeScript Patterns",    views: 8200,  category: "advanced" },
  { id: "3", title: "Building AI-Powered Apps",        views: 31000, category: "ai" },
  { id: "4", title: "Database Performance Tips",       views: 5600,  category: "database" },
  { id: "5", title: "CSS Grid vs Flexbox in 2026",     views: 9800,  category: "css" },
];

async function handlePosts(request: Request, operations: OperationRecorder | undefined): Promise<NextResponse> {
  const scenario = new URL(request.url).searchParams.get("scenario") ?? "normal";

  if (scenario === "slow") {
    const posts = await operations!.measure("db.posts.findAll", async () => {
      await new Promise((r) => setTimeout(r, 1800));
      return POSTS;
    });
    const enriched = await operations!.measure("content.enrich", async () => {
      await new Promise((r) => setTimeout(r, 900));
      return posts.map((p) => ({ ...p, excerpt: `Read more about ${p.title}...` }));
    });
    return NextResponse.json({ success: true, posts: enriched, total: enriched.length, cacheHit: false });
  }

  if (scenario === "failure") {
    await operations!.measure("db.posts.findAll", async () => { await new Promise((r) => setTimeout(r, 200)); });
    return NextResponse.json(
      { success: false, message: "Database connection pool exhausted. Retry after backoff." },
      { status: 503 },
    );
  }

  if (scenario === "cache-miss") {
    await operations!.measure("cache.lookup",    async () => { await new Promise((r) => setTimeout(r, 50)); });
    const posts = await operations!.measure("db.posts.findAll", async () => {
      await new Promise((r) => setTimeout(r, 1200));
      return POSTS;
    });
    await operations!.measure("cache.write",    async () => { await new Promise((r) => setTimeout(r, 80)); });
    return NextResponse.json({ success: true, posts, total: posts.length, cacheHit: false });
  }

  // normal
  const posts = await operations!.measure("cache.lookup", async () => {
    await new Promise((r) => setTimeout(r, 12));
    return POSTS;
  });
  return NextResponse.json({ success: true, posts, total: posts.length, cacheHit: true });
}

export const GET  = withApiMonitoring(async (req, _ctx, ops) => handlePosts(req, ops));
export const POST = withApiMonitoring(async (req, _ctx, ops) => handlePosts(req, ops));
