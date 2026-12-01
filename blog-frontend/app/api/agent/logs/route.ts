import { NextResponse } from "next/server";

import { getRequestLogsPaginated } from "@/agent/store";
import { authorizeAdminApi, getCurrentSession } from "@/auth/guards";
import { consumeRateLimit } from "@/agent/runtime/rate-limiter";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

export const GET = withApiMonitoring(async (request: Request) => {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  try {
    const session = await getCurrentSession();

    if (!session) {
      return NextResponse.json(
        { success: false, message: "Authentication required." },
        { status: 401 },
      );
    }

    const rateLimit = await consumeRateLimit(
      session.user.id,
      "logs",
      120,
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

    const url = new URL(request.url);
    const pageParam = Number(url.searchParams.get("page") ?? "1");
    const limitParam = Number(url.searchParams.get("limit") ?? DEFAULT_LIMIT);

    const page = Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;
    const limit = Number.isFinite(limitParam) && limitParam >= 1
      ? Math.min(Math.floor(limitParam), MAX_LIMIT)
      : DEFAULT_LIMIT;

    const offset = (page - 1) * limit;

    const { logs, total } = await getRequestLogsPaginated(limit, offset);

    return NextResponse.json({
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      logs,
    });
  } catch (error) {
    console.error("AGENT LOGS API FAILED:", {
      errorName:
        error instanceof Error ? error.name.slice(0, 100) : "UnknownError",
      message: "Unable to retrieve API request logs.",
    });

    return NextResponse.json(
      { error: "Unable to retrieve API request logs." },
      { status: 500 },
    );
  }
});
