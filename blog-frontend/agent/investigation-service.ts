
import {
  createSourceAnalysisTask,
} from "@/agent/ai/source-analysis-agent";

import {
  addInvestigation,
} from "@/agent/investigation-store";

import {
  upsertIssue,
  updateIssueStatusForInvestigation,
} from "@/agent/issue-store";

import {
  analyzeApiSource,
} from "@/agent/source-analysis-service";

import { upsertSecurityAlert } from "@/agent/security-store";
import { addAuditLog } from "@/agent/audit-store";
import { sendNotification } from "@/agent/notification-service";

export async function createInvestigation(
  apiPath: string,
  _requestUrl: string,
) {
  // Analyze source directly instead of making an internal HTTP request.
  // This avoids the missing admin-session cookie that caused HTTP 401.
  const sourceAnalysis = await analyzeApiSource(apiPath);

  if (!sourceAnalysis.success) {
    throw new Error("Source analysis failed.");
  }

  if (!sourceAnalysis.found) {
    throw new Error(
      `No source file found for ${apiPath}. Make sure the route exists under app/api/ and has been called at least once with operation timings.`,
    );
  }

  // Create the existing Manus task. No additional task is created.
  const aiTask = await createSourceAnalysisTask({
    apiPath,

    runtime: sourceAnalysis.runtime
      ? {
          duration: sourceAnalysis.runtime.duration,
          status: sourceAnalysis.runtime.status,
        }
      : null,

    bottleneck: sourceAnalysis.bottleneck ?? null,
    rootCause: sourceAnalysis.rootCause ?? null,
    developerRecommendation: sourceAnalysis.developerRecommendation ?? null,
    sourceContext: sourceAnalysis.sourceContext ?? null,
    securityFindings: sourceAnalysis.securityFindings ?? [],

    // Pass crash details so the AI knows what exception was thrown
    crashError: sourceAnalysis.crashError ?? null,
  });

  const investigationId = crypto.randomUUID();

  await addInvestigation({
    id: investigationId,
    apiPath,
    createdAt: Date.now(),
    status: "processing",
    taskId: aiTask.taskId,

    sourceAnalysis: {
      filePath: sourceAnalysis.filePath,
      runtime: sourceAnalysis.runtime ?? null,
      bottleneck: sourceAnalysis.bottleneck ?? null,
      rootCause: sourceAnalysis.rootCause ?? null,

      developerRecommendation:
        sourceAnalysis.developerRecommendation ?? null,

      sourceContext: sourceAnalysis.sourceContext ?? null,
    },

    ai: null,
  });

  const issue = await upsertIssue({
    apiPath,
    investigationId,

    priority:
      sourceAnalysis.developerRecommendation?.priority ?? "medium",

    bottleneck: sourceAnalysis.bottleneck ?? null,
    rootCause: sourceAnalysis.rootCause ?? null,

    recommendation: sourceAnalysis.developerRecommendation
      ? {
          title: sourceAnalysis.developerRecommendation.title,
          recommendation:
            sourceAnalysis.developerRecommendation.recommendation,
          reason: sourceAnalysis.developerRecommendation.reason,
          sourceLines:
            sourceAnalysis.developerRecommendation.sourceLines,
        }
      : null,
  });

  const updatedIssue = await updateIssueStatusForInvestigation(
    investigationId,
    "investigating",
  );

  if (!updatedIssue) {
    console.error("ISSUE LIFECYCLE UPDATE FAILED:", {
      issueId: issue.id,
      investigationId,
      apiPath,
    });
  }

  console.log("ISSUE LIFECYCLE UPDATED:", {
    issueId: updatedIssue?.id ?? issue.id,
    investigationId,
    apiPath,
    status: updatedIssue?.status ?? issue.status,
    statusUpdateSucceeded: updatedIssue !== null,
  });

  const result = {
    investigationId,
    apiPath,
    taskId: aiTask.taskId,
    sourceAnalysis,
    issueId: updatedIssue?.id ?? issue.id,
  };

  // Fire-and-forget: security alert + audit log + email notification
  void (async () => {
    try {
      const findings = sourceAnalysis.found && "securityFindings" in sourceAnalysis && sourceAnalysis.securityFindings
        ? sourceAnalysis.securityFindings
        : [];

      if (findings.length > 0) {
        await upsertSecurityAlert(apiPath, investigationId, findings);
        void sendNotification({
          event: "security_alert",
          apiPath,
          title: `Hardcoded credentials detected in ${apiPath}`,
          detail: `${findings.length} secret(s) found: ${findings.map((f: { pattern: string }) => f.pattern).join(", ")}. Rotate to env vars immediately.`,
          link: `${process.env.BETTER_AUTH_URL ?? ""}/agent/investigations/${investigationId}`,
        });
      }

      await addAuditLog({
        action: "investigation.start",
        actorId: "system",
        actorEmail: "agent@system",
        targetType: "investigation",
        targetId: investigationId,
        detail: `Investigation started for ${apiPath}`,
        timestamp: Date.now(),
      });
    } catch {
      // Never crash the main flow
    }
  })();

  return result;
}
