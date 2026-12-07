
import "server-only";

import fs from "fs";
import path from "path";

import {
  analyzeSource,
  extractSourceContext,
} from "@/agent/analyzer/source-analyzer";

import { getRequestLogs } from "@/agent/store";

import { detectBottleneck } from "@/agent/analyzer/bottleneck-analyzer";

import { generateDeveloperRecommendation } from "@/agent/analyzer/developer-recommendation-analyzer";

// ─────────────────────────────────────────────────────────────────────────────
// Security scanner — detects hardcoded secrets in source code
// ─────────────────────────────────────────────────────────────────────────────

export type SecurityFinding = {
  line: number;
  code: string;
  type: "hardcoded-secret" | "hardcoded-key" | "hardcoded-token";
  pattern: string;
  severity: "critical";
  description: string;
};

const SECRET_PATTERNS: { regex: RegExp; type: SecurityFinding["type"]; label: string }[] = [
  {
    // Matches our demo keys: stripe_secret_DEMO_...
    regex: /\b(stripe_secret_[A-Za-z0-9_]{10,})/g,
    type: "hardcoded-key",
    label: "Stripe secret key (hardcoded)",
  },
  {
    // Matches our demo keys: stripe_pub_DEMO_...
    regex: /\b(stripe_pub_[A-Za-z0-9_]{10,})/g,
    type: "hardcoded-key",
    label: "Stripe publishable key (hardcoded)",
  },
  {
    // Matches our demo webhook secret
    regex: /\b(webhook_secret_[A-Za-z0-9_]{10,})/g,
    type: "hardcoded-secret",
    label: "Webhook secret (hardcoded)",
  },
  {
    // Matches our demo billing key
    regex: /\b(billing_api_key_[A-Za-z0-9_]{10,})/g,
    type: "hardcoded-key",
    label: "Internal billing API key (hardcoded)",
  },
  {
    regex: /(?:const|let|var)\s+\w*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY)\w*\s*=\s*["'`][A-Za-z0-9_\-]{16,}["'`]/gi,
    type: "hardcoded-secret",
    label: "Hardcoded API key or secret",
  },
  {
    regex: /(?:const|let|var)\s+\w*(?:KEY|SECRET|TOKEN)\w*\s*=\s*["'`][A-Za-z0-9_\-]{20,}["'`]/gi,
    type: "hardcoded-key",
    label: "Hardcoded credential",
  },
];

export function scanSourceForSecrets(source: string): SecurityFinding[] {
  const lines = source.split("\n");
  const findings: SecurityFinding[] = [];

  for (const pattern of SECRET_PATTERNS) {
    // Reset regex state
    pattern.regex.lastIndex = 0;

    let match: RegExpExecArray | null;

    while ((match = pattern.regex.exec(source)) !== null) {
      // Find which line this match is on
      const linesBefore = source.slice(0, match.index).split("\n");
      const lineNumber = linesBefore.length;
      const lineContent = lines[lineNumber - 1] ?? "";

      // Skip comment lines
      if (lineContent.trim().startsWith("//") || lineContent.trim().startsWith("*")) {
        continue;
      }

      // Avoid duplicate findings on the same line
      const alreadyFound = findings.some((f) => f.line === lineNumber);
      if (alreadyFound) continue;

      findings.push({
        line: lineNumber,
        code: lineContent.trim().slice(0, 120),
        type: pattern.type,
        pattern: pattern.label,
        severity: "critical",
        description:
          `${pattern.label} detected at line ${lineNumber}. ` +
          `Hardcoded credentials are readable by anyone with source code access, ` +
          `show up in git history, and cannot be rotated without a code deploy. ` +
          `Move this value to an environment variable immediately.`,
      });
    }
  }

  return findings;
}

function analyzeRootCause(
  duration: number,
  bottleneck: {
    name: string;
    duration: number;
  },
  operations: {
    name: string;
    duration: number;
  }[],
  matches: {
    name: string;
    type: string;
    line: number;
    code: string;
  }[],
) {
  const operation = operations.find(
    (item) => item.name.toLowerCase() === bottleneck.name.toLowerCase(),
  );

  return {
    likelyCause: bottleneck.name,

    explanation: operation
      ? `${bottleneck.name} accounts for ${operation.duration}ms of the ${duration}ms request.`
      : `${bottleneck.name} was identified as the primary request bottleneck.`,

    duration,

    bottleneckDuration: bottleneck.duration,

    sourceLines: matches.map((match) => match.line),
  };
}

function apiPathToRouteCandidates(apiPath: string): string[] {
  if (
    !apiPath.startsWith("/api/") ||
    apiPath.length > 200 ||
    apiPath.includes("?") ||
    apiPath.includes("#") ||
    apiPath.includes("\\") ||
    apiPath.includes("\0")
  ) {
    return [];
  }

  const segments = apiPath.slice(1).split("/");

  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        !/^[a-zA-Z0-9_[\].-]+$/.test(segment),
    )
  ) {
    return [];
  }

  const apiRoot = path.resolve(process.cwd(), "app", "api");

  const candidates = [
    path.resolve(apiRoot, ...segments.slice(1), "route.ts"),
    path.resolve(apiRoot, ...segments.slice(1), "route.js"),
  ];

  return candidates.filter((candidate) => {
    const relative = path.relative(apiRoot, candidate);

    return (
      relative !== "" &&
      !relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative)
    );
  });
}

function mapBottleneckToSource(
  bottleneckName: string,
  operations: {
    name: string;
    type: string;
    line: number;
    code: string;
  }[],
) {
  const normalizedName = bottleneckName.toLowerCase();

  // 1. Exact match first.
  let matches = operations.filter(
    (op) => op.name.toLowerCase() === normalizedName,
  );

  // 2. Substring match — covers cases like bottleneck "demo-simulated-delay"
  //    matching a source operation also named "demo-simulated-delay".
  if (matches.length === 0) {
    matches = operations.filter((op) => {
      const opName = op.name.toLowerCase();
      return (
        normalizedName.includes(opName) || opName.includes(normalizedName)
      );
    });
  }

  // 3. Well-known semantic aliases.
  if (matches.length === 0) {
    matches = operations.filter((op) => {
      const opName = op.name.toLowerCase();

      if (normalizedName.includes("patch") && normalizedName.includes("commit")) {
        return opName.includes("patch") || opName.includes("commit");
      }
      if (normalizedName.includes("fetch")) return opName.includes("fetch");
      if (normalizedName.includes("request.json")) return opName.includes("request.json");
      if (normalizedName.includes("formdata")) return opName.includes("formdata");

      return false;
    });
  }

  if (matches.length === 0) {
    return null;
  }

  return {
    operation: bottleneckName,
    lines: matches.map((op) => op.line),
    matches,
  };
}

export async function analyzeApiSource(apiPath: string) {
  const candidates = apiPathToRouteCandidates(apiPath);

  if (candidates.length === 0) {
    return {
      success: false as const,
      found: false as const,
      message: "Invalid API route format.",
    };
  }

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) {
      continue;
    }

    const source = fs.readFileSync(filePath, "utf-8");

    const relativePath = path
      .relative(process.cwd(), filePath)
      .replace(/\\/g, "/");

    const analysis = analyzeSource(source, relativePath);

    // Security scan — always runs regardless of runtime data
    const securityFindings = scanSourceForSecrets(source);

    const logs = await getRequestLogs();

    // Match logs for this path — also accept logs without operations so we
    // can at least get runtime duration even if no timing breakdown exists.
    const matchingLogs = logs
      .filter((log) => {
        const normalizedLog = log.path === apiPath;
        // also accept path with trailing slash stripped
        const normalizedAlt =
          log.path === apiPath.replace(/\/$/, "") ||
          log.path.replace(/\/$/, "") === apiPath.replace(/\/$/, "");
        return normalizedLog || normalizedAlt;
      })
      .sort((a, b) => b.timestamp - a.timestamp);

    // Prefer a log that has operation timings; fall back to any log.
    const latestLogWithOps = matchingLogs.find(
      (log) => log.operations && log.operations.length > 0,
    );
    const latestLog = latestLogWithOps ?? matchingLogs[0] ?? null;

    let bottleneck = null;

    if (latestLogWithOps) {
      bottleneck = detectBottleneck(
        latestLogWithOps.duration,
        latestLogWithOps.operations ?? [],
      );
    }

    let sourceLocation: {
      operation: string;
      filePath: string;
      lines: number[];
      matches: {
        name: string;
        type: string;
        line: number;
        code: string;
      }[];
    } | null = null;

    let sourceContext = null;

    if (bottleneck) {
      const mappedSource = mapBottleneckToSource(
        bottleneck.name,
        analysis.operations,
      );

      if (mappedSource) {
        sourceLocation = {
          ...mappedSource,
          filePath: relativePath,
        };

        sourceContext = extractSourceContext(
          source,
          mappedSource.lines,
          3,
        );
      }
    }

    // Fallback: if bottleneck mapping produced no source location, still
    // provide the full source file as context so the AI has code to analyse.
    if (!sourceContext && source.trim().length > 0) {
      const sourceLines = source.split("\n");
      const MAX_FALLBACK_LINES = 80;
      const endLine = Math.min(sourceLines.length, MAX_FALLBACK_LINES);
      sourceContext = {
        startLine: 1,
        endLine,
        code: sourceLines
          .slice(0, endLine)
          .map((line, i) => `${i + 1}: ${line}`)
          .join("\n"),
      };
    }

    let rootCause = null;

    if (bottleneck && latestLog && sourceLocation) {
      rootCause = analyzeRootCause(
        latestLog.duration,
        bottleneck,
        latestLog.operations ?? [],
        sourceLocation.matches,
      );
    }

    let developerRecommendation = null;

    if (rootCause) {
      const percentage = bottleneck ? bottleneck.percentage : 0;

      const confidence =
        percentage >= 80 && sourceLocation
          ? "high"
          : percentage >= 50 || sourceLocation
            ? "medium"
            : "low";

      developerRecommendation = generateDeveloperRecommendation({
        category:
          rootCause.likelyCause.toLowerCase().includes("sanity") ||
          rootCause.likelyCause.toLowerCase().includes("commit") ||
          rootCause.likelyCause.toLowerCase().includes("patch")
            ? "database-operation"
            : "unknown",

        confidence,

        operation: rootCause.likelyCause,

        duration: rootCause.bottleneckDuration,

        percentage,

        evidence: [
          {
            type: "runtime",
            message: rootCause.explanation,
          },

          {
            type: "bottleneck",
            message: `${rootCause.likelyCause} accounts for ${percentage}% of the measured request duration.`,
          },

          ...(sourceLocation
            ? [
                {
                  type: "source" as const,
                  message: `The operation maps to source lines ${sourceLocation.lines.join(", ")}.`,
                },
              ]
            : []),
        ],
      });
    }

    return {
      success: true as const,
      found: true as const,
      apiPath,
      ...analysis,

      runtime: latestLog
        ? {
            duration: latestLog.duration,
            status: latestLog.status,
            timestamp: latestLog.timestamp,
            operations: latestLog.operations,
          }
        : null,

      // Crash details from the latest log — present when handler threw
      crashError: latestLog?.errorType
        ? {
            errorType:    latestLog.errorType,
            errorMessage: latestLog.errorMessage ?? null,
          }
        : null,

      bottleneck,
      sourceLocation,
      sourceContext,
      rootCause,
      developerRecommendation,
      securityFindings,
    };
  }

  return {
    success: true as const,
    found: false as const,
    apiPath,
    message: "Source file could not be found.",
  };
}
