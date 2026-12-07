
import { getInvestigations } from "@/agent/investigation-store";

import {
  analyzeRecentApiHealth,
  type ApiHealthResult,
} from "@/agent/analyzer/health-analyzer";

import { resolveApiRoute } from "@/agent/runtime/route-matcher";

import { createInvestigation } from "@/agent/investigation-service";

import { getRequestLogs } from "@/agent/store";
import { getIssues } from "@/agent/issue-store";

import {
  evaluateAutomaticInvestigation,
  type AutomaticInvestigationDecision,
} from "@/agent/automatic-investigation-policy";

import { runAutomaticInvestigation } from "@/agent/automatic-investigation-runner";

export type { AutomaticInvestigationDecision } from "@/agent/automatic-investigation-policy";

const COOLDOWN_MS = 10 * 60 * 1000;
const MIN_REQUESTS = 3;

export async function shouldAutomaticallyInvestigate(
  health: ApiHealthResult,
): Promise<AutomaticInvestigationDecision> {
  const normalizedPath = resolveApiRoute(health.path) ?? health.path;

  // Excluded routes and insufficient traffic need no store reads.
  if (
    normalizedPath.startsWith("/api/agent") ||
    health.totalCalls < MIN_REQUESTS
  ) {
    return evaluateAutomaticInvestigation(health);
  }

  const issues = await getIssues();

const activeIssue = issues.some((issue) => {
    const issuePath = resolveApiRoute(issue.apiPath) ?? issue.apiPath;

    return issuePath === normalizedPath && issue.status === "investigating";
  });

  const now = Date.now();

  const investigations = await getInvestigations();

  const recentInvestigation = investigations.some((investigation) => {
    const investigationPath =
      resolveApiRoute(investigation.apiPath) ?? investigation.apiPath;

    const age = now - investigation.createdAt;

    return (
      investigationPath === normalizedPath && age >= 0 && age < COOLDOWN_MS
    );
  });

  return evaluateAutomaticInvestigation(health, {
    hasActiveIssue: activeIssue,
    hasRecentInvestigation: recentInvestigation,
  });
}

export async function triggerAutomaticInvestigation(
  apiPath: string,
  requestUrl: string,
): Promise<void> {
  const normalizedPath = resolveApiRoute(apiPath) ?? apiPath;

  // Never automatically investigate the agent's own APIs.
  if (normalizedPath.startsWith("/api/agent")) {
    return;
  }

  const allLogs = await getRequestLogs();

const matchingLogs = allLogs
  .filter((log) => (resolveApiRoute(log.path) ?? log.path) === normalizedPath)
  .sort((a, b) => b.timestamp - a.timestamp);

  const latestMatchingLog = matchingLogs[0];

  // Skip only if the last 3 requests were ALL auth failures —
  // a single 401 mixed with 500s should still be investigated.
  const recentAuthFailures = matchingLogs
    .slice(0, 3)
    .filter((log) => log.status === 401 || log.status === 403);

  if (recentAuthFailures.length >= 3) {
    console.log("AUTOMATIC INVESTIGATION SKIPPED:", {
      apiPath: normalizedPath,
      reason: "Recent requests all failed authentication.",
    });
    return;
  }

  void latestMatchingLog; // used above for auth check

  const health = await analyzeRecentApiHealth(normalizedPath);

  if (!health) {
    return;
  }

  try {
    const result = await runAutomaticInvestigation(normalizedPath, {
      getHealth: () => health,

      decide: shouldAutomaticallyInvestigate,

      startInvestigation: async (path) => {
        console.log("AUTOMATIC INVESTIGATION STARTED:", {
          apiPath: path,
          health: health.health,
        });

        return createInvestigation(path, requestUrl);
      },
    });

    if (result.status === "skipped") {
      console.log("AUTOMATIC INVESTIGATION SKIPPED:", {
        apiPath: normalizedPath,
        reason: result.reason,
      });

      return;
    }

    console.log("AUTOMATIC INVESTIGATION CREATED:", {
      apiPath: normalizedPath,
      investigationId: result.investigation.investigationId,
      taskId: result.investigation.taskId,
    });
  } catch (error) {
    console.error("AUTOMATIC INVESTIGATION FAILED:", {
      apiPath: normalizedPath,
      errorName:
        error instanceof Error ? error.name.slice(0, 100) : "UnknownError",
      message: "Automatic investigation could not be completed.",
    });
  }
}
