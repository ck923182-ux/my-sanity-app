import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";

/**
 * Temporary debug endpoint — traces every step of the auto-investigation pipeline.
 * Hit this AFTER hitting /api/demo/crash 5+ times.
 * Shows exactly where the pipeline stops.
 */
export async function GET() {
  const trace: Record<string, unknown> = {};

  try {
    // 1. How many logs exist for /api/demo/crash?
    const { getRequestLogs } = await import("@/agent/store");
    const allLogs = await getRequestLogs();
    const crashLogs = allLogs.filter((l) => l.path.includes("/api/demo/crash"));
    trace.total_logs = allLogs.length;
    trace.crash_logs = crashLogs.length;
    trace.crash_statuses = crashLogs.map((l) => l.status);
    trace.crash_error_types = crashLogs.map((l) => l.errorType ?? "none");

    // 2. What does resolveApiRoute return for the crash path?
    const { resolveApiRoute } = await import("@/agent/runtime/route-matcher");
    const resolved = resolveApiRoute("/api/demo/crash");
    trace.resolved_path = resolved;

    // 3. What does analyzeRecentApiHealth return?
    const { analyzeRecentApiHealth } = await import("@/agent/analyzer/health-analyzer");
    const health = await analyzeRecentApiHealth("/api/demo/crash");
    trace.health = health
      ? {
          totalCalls: health.totalCalls,
          serverErrorCalls: health.serverErrorCalls,
          errorRate: health.errorRate,
          health: health.health,
        }
      : null;

    // 4. What does evaluateAutomaticInvestigation decide?
    if (health) {
      const { evaluateAutomaticInvestigation } = await import("@/agent/automatic-investigation-policy");
      const decision = evaluateAutomaticInvestigation(health);
      trace.decision = decision;
    }

    // 5. Any existing issues or investigations for this path?
    const { getIssues } = await import("@/agent/issue-store");
    const { getInvestigations } = await import("@/agent/investigation-store");
    const issues = await getIssues();
    const investigations = await getInvestigations();

    const crashIssues = issues.filter((i) => i.apiPath.includes("/api/demo/crash"));
    const crashInvestigations = investigations.filter((i) => i.apiPath.includes("/api/demo/crash"));

    trace.existing_issues = crashIssues.map((i) => ({ status: i.status, apiPath: i.apiPath }));
    trace.existing_investigations = crashInvestigations.map((i) => ({
      status: i.status,
      createdAt: new Date(i.createdAt).toISOString(),
      apiPath: i.apiPath,
    }));

    // 6. Try triggering manually right now
    if (health && crashLogs.length >= 3) {
      const { shouldAutomaticallyInvestigate } = await import("@/agent/automatic-investigator");
      const fullDecision = await shouldAutomaticallyInvestigate(health);
      trace.full_decision_with_context = fullDecision;
    }

  } catch (e) {
    trace.error = e instanceof Error ? e.message : String(e);
  }

  return NextResponse.json(trace, { status: 200 });
}
