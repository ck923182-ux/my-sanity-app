import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const checkPath = url.searchParams.get("path") ?? "/api/demo/crash";

  const trace: Record<string, unknown> = {};

  try {
    const { getRequestLogs } = await import("@/agent/store");
    const allLogs = await getRequestLogs();

    // Show all unique paths in DB
    const allPaths = [...new Set(allLogs.map((l) => l.path))];
    trace.total_logs = allLogs.length;
    trace.all_paths = allPaths;

    // Check the specific path
    const pathLogs = allLogs.filter((l) => l.path.includes(checkPath.replace("/api/demo/", "")));
    trace.path_checked = checkPath;
    trace.path_logs = pathLogs.length;
    trace.path_statuses = pathLogs.map((l) => l.status);
    trace.path_error_types = pathLogs.map((l) => l.errorType ?? "none");
    trace.path_is_duplicate = pathLogs.map((l) => l.isDuplicate);

    // Route matcher result
    const { resolveApiRoute } = await import("@/agent/runtime/route-matcher");
    trace.resolved = resolveApiRoute(checkPath);

    // Health analysis
    const { analyzeRecentApiHealth } = await import("@/agent/analyzer/health-analyzer");
    const health = await analyzeRecentApiHealth(checkPath);
    trace.health = health ? {
      totalCalls: health.totalCalls,
      serverErrorCalls: health.serverErrorCalls,
      errorRate: health.errorRate,
      health: health.health,
    } : null;

    // Policy decision
    if (health) {
      const { evaluateAutomaticInvestigation } = await import("@/agent/automatic-investigation-policy");
      trace.policy_decision = evaluateAutomaticInvestigation(health);

      const { shouldAutomaticallyInvestigate } = await import("@/agent/automatic-investigator");
      trace.full_decision = await shouldAutomaticallyInvestigate(health);
    }

    // Existing investigations/issues
    const { getInvestigations } = await import("@/agent/investigation-store");
    const { getIssues } = await import("@/agent/issue-store");
    const investigations = await getInvestigations();
    const issues = await getIssues();
    trace.all_investigations = investigations.map((i) => ({ apiPath: i.apiPath, status: i.status, age_minutes: Math.round((Date.now() - i.createdAt) / 60000) }));
    trace.all_issues = issues.map((i) => ({ apiPath: i.apiPath, status: i.status }));

  } catch (e) {
    trace.error = e instanceof Error ? e.message : String(e);
  }

  return NextResponse.json(trace);
}
