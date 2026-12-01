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
}

export function buildSourceAnalysisPrompt(
  input: SourceAnalysisAiInput
): string {
  const hasSecurityIssues =
    input.securityFindings && input.securityFindings.length > 0;

  return `
You are an AI software debugging and security assistant.

Analyze the API issue using ONLY the evidence provided below.
Do not invent information that is not present in the evidence.

${hasSecurityIssues ? `⚠️  SECURITY ALERT: This API has hardcoded credentials. Treat this as the HIGHEST priority issue.` : ""}

Your job is to:
1. Explain the likely root cause (performance or security).
2. Identify the relevant source lines.
3. Suggest a practical developer fix.
4. Clearly distinguish evidence from assumptions.

API:
${input.apiPath}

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
Explain the most likely cause. If security credentials are hardcoded, lead with that.

EVIDENCE:
List the concrete evidence supporting the analysis.

SOURCE:
Identify the relevant source lines and explain their role.

RECOMMENDATION:
Give practical next steps. For hardcoded secrets: explain how to rotate the key, move it to env vars, and scan git history.

ASSUMPTIONS:
Clearly mention anything that cannot be confirmed from the available evidence.

Keep the response concise and technical.
`
}