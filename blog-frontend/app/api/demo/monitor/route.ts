
import { NextResponse } from "next/server";

import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import {
  authorizeAdminApi,
  getCurrentSession,
} from "@/auth/guards";
import { consumeRateLimit } from "@/agent/runtime/rate-limiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEMO_DELAY_MS = 2500;

const ALLOWED_SCENARIOS = ["success", "failure", "slow"] as const;

type DemoScenario = (typeof ALLOWED_SCENARIOS)[number];

export const GET = withApiMonitoring(
  async (request: Request, _context, operations) => {
    // This demonstration endpoint must never run in production.
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        {
          success: false,
          message: "Demo endpoint is disabled in production.",
        },
        { status: 404 },
      );
    }

    const authError = await authorizeAdminApi();

    if (authError) return authError;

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
      "demo-monitor",
      20,
      60_000,
    );

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          message: "Demo rate limit exceeded.",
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

    const scenario = new URL(request.url).searchParams.get("scenario");

    if (
      !scenario ||
      !ALLOWED_SCENARIOS.includes(scenario as DemoScenario)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid scenario. Choose success, failure, or slow.",
          allowedScenarios: ALLOWED_SCENARIOS,
        },
        { status: 400 },
      );
    }

    const selectedScenario = scenario as DemoScenario;

    if (selectedScenario === "success") {
      return NextResponse.json({
        success: true,
        scenario: selectedScenario,
        message: "Demo API request completed successfully.",
      });
    }

    if (selectedScenario === "failure") {
      return NextResponse.json(
        {
          success: false,
          scenario: selectedScenario,
          message: "Controlled demo failure: simulated server error.",
        },
        { status: 500 },
      );
    }

    const delay = await operations!.measure(
      "demo-simulated-delay",
      async () => {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, DEMO_DELAY_MS);
        });

        return DEMO_DELAY_MS;
      },
    );

    return NextResponse.json({
      success: true,
      scenario: selectedScenario,
      message: "Slow demo API request completed successfully.",
      simulatedDelayMs: delay,
    });
  },
);
