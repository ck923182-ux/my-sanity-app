export type SourceAnalysisAiInput = {
  apiPath: string

  runtime: {
    duration: number
    status: number
  } | null

  bottleneck: {
    name: string
    duration: number
    percentage: number
  } | null

  rootCause: {
    likelyCause: string
    explanation: string
    duration: number
    bottleneckDuration: number
    sourceLines: number[]
  } | null

  developerRecommendation: {
    priority: "high" | "medium" | "low"
    title: string
    recommendation: string
    reason: string
    sourceLines: number[]
  } | null

  sourceContext: {
    startLine: number
    endLine: number
    code: string
  } | null

  securityFindings?: {
    line: number
    code: string
    type: string
    pattern: string
    severity: string
    description: string
  }[]

  // Server crash details — set when the handler threw an unhandled exception
  crashError?: {
    errorType: string
    errorMessage: string | null
  } | null
}

export function buildSourceAnalysisPrompt(
  input: SourceAnalysisAiInput
): string {
  const hasSecurityIssues = input.securityFindings && input.securityFindings.length > 0;
  const hasCrash = input.crashError != null;

  return `
You are an AI software debugging and security assistant.

Analyze the API issue using ONLY the evidence provided below.
Do not invent information that is not present in the evidence.

${hasCrash ? `🔴 SERVER CRASH DETECTED: This API threw an unhandled exception. Treat this as the HIGHEST priority issue.` : ""}
${hasSecurityIssues ? `⚠️  SECURITY ALERT: This API has hardcoded credentials. Treat this as the HIGHEST priority issue.` : ""}

Your job is to:
1. Explain the root cause — especially if the server crashed.
2. Identify the relevant source lines.
3. Suggest a practical developer fix.
4. Clearly distinguish evidence from assumptions.

API:
${input.apiPath}

${hasCrash ? `
SERVER CRASH DETAILS:
- Error Type: ${input.crashError!.errorType}
- Error Message: ${input.crashError!.errorMessage ?? "No message captured"}

This exception was thrown by the handler and caused an HTTP 500 response.
Analyze the source code to identify what triggered this error type and how to fix it.
` : ""}

${hasSecurityIssues ? `
CRITICAL SECURITY FINDINGS:
${input.securityFindings!.map((f) =>
  `- ${f.pattern} at line ${f.line}: ${f.code}\n  Risk: ${f.description}`
).join("\n")}
` : ""}

Runtime:
${
  input.runtime
    ? `- Total duration: ${input.runtime.duration}ms\n- HTTP status: ${input.runtime.status}`
    : "No runtime data available."
}

Bottleneck:
${
  input.bottleneck
    ? `- Operation: ${input.bottleneck.name}\n- Duration: ${input.bottleneck.duration}ms\n- Request duration percentage: ${input.bottleneck.percentage}%`
    : "No bottleneck detected."
}

Root Cause Analysis:
${
  input.rootCause
    ? `- Likely cause: ${input.rootCause.likelyCause}\n- Explanation: ${input.rootCause.explanation}\n- Source lines: ${input.rootCause.sourceLines.join(", ")}`
    : "No root cause analysis available."
}

Developer Recommendation:
${
  input.developerRecommendation
    ? `- Priority: ${input.developerRecommendation.priority}\n- Title: ${input.developerRecommendation.title}\n- Recommendation: ${input.developerRecommendation.recommendation}\n- Reason: ${input.developerRecommendation.reason}\n- Source lines: ${input.developerRecommendation.sourceLines.join(", ")}`
    : "No developer recommendation available."
}

Source Context:
${
  input.sourceContext
    ? `Lines ${input.sourceContext.startLine}-${input.sourceContext.endLine}:\n\n${input.sourceContext.code}`
    : "No source context available."
}

Return your analysis using this structure:

ROOT CAUSE:
Explain the most likely cause. If the server crashed, explain what threw the exception and why.

EVIDENCE:
List the concrete evidence — error type, error message, source lines, runtime data.

SOURCE:
Identify the relevant source lines and explain their role in the crash or issue.

RECOMMENDATION:
Give practical next steps the developer must take to fix this.

ASSUMPTIONS:
Clearly mention anything that cannot be confirmed from the available evidence.

Keep the response concise and technical.
`
}