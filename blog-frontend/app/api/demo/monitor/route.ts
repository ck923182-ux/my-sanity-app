import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEMO_DELAY_MS = 2500;
const ALLOWED_SCENARIOS = ["success", "failure", "slow"] as const;
type DemoScenario = (typeof ALLOWED_SCENARIOS)[number];

export const GET = withApiMonitoring(
  async (request: Request, _context, operations) => {
    const scenario = new URL(request.url).searchParams.get("scenario");

    if (!scenario || !ALLOWED_SCENARIOS.includes(scenario as DemoScenario)) {
      return NextResponse.json(
        { success: false, message: "Invalid scenario. Choose: success, failure, or slow.", allowedScenarios: ALLOWED_SCENARIOS },
        { status: 400 },
      );
    }

    const s = scenario as DemoScenario;

    if (s === "success") {
      return NextResponse.json({ success: true, scenario: s, message: "Demo API request completed successfully." });
    }

    if (s === "failure") {
      return NextResponse.json(
        { success: false, scenario: s, message: "Controlled demo failure: simulated server error." },
        { status: 500 },
      );
    }

    // slow
    const delay = await operations!.measure("demo-simulated-delay", async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, DEMO_DELAY_MS));
      return DEMO_DELAY_MS;
    });

    return NextResponse.json({ success: true, scenario: s, message: "Slow demo request completed.", simulatedDelayMs: delay });
  },
);
