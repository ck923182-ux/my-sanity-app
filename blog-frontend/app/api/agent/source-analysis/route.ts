
import { NextResponse } from "next/server";

import { authorizeAdminApi, getCurrentSession } from "@/auth/guards";

import { consumeRateLimit } from "@/agent/runtime/rate-limiter";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";

import { analyzeApiSource } from "@/agent/source-analysis-service";

export const GET = withApiMonitoring(async (request: Request) => {
  const authError = await authorizeAdminApi();

  if (authError) return authError;

  try {
    const session = await getCurrentSession();

    if (!session) {
      return NextResponse.json(
        {
          success: false,
          message: "Authentication required.",
        },
        { status: 401 },
      );
    }

    const rateLimit = await consumeRateLimit(
      session.user.id,
      "source-analysis",
      10,
      60_000,
    );

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          message: "Rate limit exceeded. Please try again later.",
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfter),
            "X-RateLimit-Limit": String(rateLimit.limit),
            "X-RateLimit-Remaining": "0",
          },
        },
      );
    }

    const { searchParams } = new URL(request.url);
    const apiPath = searchParams.get("path");

    if (
      !apiPath ||
      !apiPath.startsWith("/api/") ||
      apiPath.length > 200 ||
      apiPath.includes("?") ||
      apiPath.includes("#") ||
      apiPath.includes("\\") ||
      apiPath.includes("\0")
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid API path.",
        },
        { status: 400 },
      );
    }

    const result = await analyzeApiSource(apiPath);

    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error("Source analysis error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Failed to analyze API source.",
      },
      { status: 500 },
    );
  }
});
