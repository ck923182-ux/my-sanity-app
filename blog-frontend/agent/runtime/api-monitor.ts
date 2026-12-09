
import { addRequestLog, reserveRequest } from "../store";
import { triggerAutomaticInvestigation } from "../automatic-investigator";
import { measureOperation, type OperationTiming } from "./operation-monitor";
import { checkApiRecovery } from "../recovery-service";
import { createHmac } from "node:crypto";
import { resolveApiRoute } from "./route-matcher";
import { extractCallerInfo } from "./caller-info";

function getSafeErrorDetails(error: unknown) {
  if (error instanceof Error) {
    return {
      errorName: error.name.slice(0, 100),
      message: "An internal operation failed.",
    };
  }

  return {
    errorName: "UnknownError",
    message: "An internal operation failed.",
  };
}

function getSafeApiPath(request: Request): string {
  const pathname = new URL(request.url).pathname;

  try {
    return resolveApiRoute(pathname) ?? pathname;
  } catch (error) {
    console.error("API ROUTE NORMALIZATION FAILED:", {
      ...getSafeErrorDetails(error),
    });

    return pathname;
  }
}

type ApiRouteHandler = (
  request: Request,
  context?: unknown,
  operations?: OperationRecorder,
) => Response | Promise<Response>;

export type OperationRecorder = {
  measure: <T>(name: string, operation: () => Promise<T>) => Promise<T>;
};

async function getRequestBody(request: Request): Promise<string> {
  if (request.method === "GET" || request.method === "HEAD") {
    return "";
  }

  const MAX_FINGERPRINT_BODY_SIZE = 64 * 1024;

  const uniqueUnfingerprintableMarker = () =>
    `__UNFINGERPRINTABLE__:${crypto.randomUUID()}`;

  const contentLength = Number(request.headers.get("content-length"));

  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_FINGERPRINT_BODY_SIZE
  ) {
    return uniqueUnfingerprintableMarker();
  }

  try {
    const body = request.clone().body;

    if (!body) {
      return "";
    }

    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > MAX_FINGERPRINT_BODY_SIZE) {
        await reader.cancel();
        return uniqueUnfingerprintableMarker();
      }

      chunks.push(value);
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;

    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return new TextDecoder().decode(combined);
  } catch {
    return uniqueUnfingerprintableMarker();
  }
}

function createRequestFingerprint(request: Request, body: string): string {
  const url = new URL(request.url);

  const ignoredParams = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "gclid",
    "fbclid",
  ]);

  const normalizedParams = [...url.searchParams.entries()]
    .filter(([key]) => !ignoredParams.has(key.toLowerCase()))
    .sort(([keyA, valueA], [keyB, valueB]) => {
      const keyComparison = keyA.localeCompare(keyB);

      return keyComparison !== 0 ? keyComparison : valueA.localeCompare(valueB);
    });

  const normalizedSearch = new URLSearchParams(normalizedParams).toString();

  const fingerprintData = [
    request.method.toUpperCase(),
    url.pathname,
    normalizedSearch,
    body,
  ].join(":");

  const secret = process.env.BETTER_AUTH_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("Monitoring fingerprint secret is not configured.");
  }

  return createHmac("sha256", secret).update(fingerprintData).digest("hex");
}

type MonitoringLog = {
  id: string;
  method: string;
  path: string;
  status: number;
  duration: number;
  timestamp: number;
  userAgent?: string;
  requestFingerprint: string;
  isDuplicate: boolean;
  duplicateOf?: string;
  duplicateCount: number;
  operations: OperationTiming[];
  // Caller identity
  ip?: string;
  country?: string;
  platform?: string;
  device?: string;
  browser?: string;
  // Server error
  errorType?: string;
  errorMessage?: string;
};

async function processMonitoringLog(
  log: MonitoringLog,
  requestUrl: string,
): Promise<void> {
  // Never store logs for the agent's own internal routes — they would flood
  // the log table and hide real user API entries.
  if (log.path.startsWith("/api/agent")) {
    return;
  }

  // Persist the request log. Persistence failures must not affect the API result.
  try {
    await addRequestLog(log);
  } catch (error) {
    console.error("API MONITOR PERSISTENCE FAILED:", {
      requestId: log.id,
      path: log.path,
      ...getSafeErrorDetails(error),
    });
  }

  // Recovery verification remains independent of log persistence.
  try {
    void checkApiRecovery(log.path).catch((error) => {
      console.error("API RECOVERY CHECK FAILED:", {
        requestId: log.id,
        path: log.path,
        ...getSafeErrorDetails(error),
      });
    });
  } catch (error) {
    console.error("API RECOVERY CHECK FAILED:", {
      requestId: log.id,
      path: log.path,
      ...getSafeErrorDetails(error),
    });
  }

  // Automatic investigation remains fire-and-forget.
  try {
    const safeRequestUrl = new URL(requestUrl);
    safeRequestUrl.search = "";
    safeRequestUrl.hash = "";

    void triggerAutomaticInvestigation(
      log.path,
      safeRequestUrl.toString(),
    ).catch((error) => {
      console.error("AUTOMATIC INVESTIGATION FAILED:", {
        requestId: log.id,
        path: log.path,
        ...getSafeErrorDetails(error),
      });
    });
  } catch (error) {
    console.error("AUTOMATIC INVESTIGATION COULD NOT START:", {
      requestId: log.id,
      path: log.path,
      ...getSafeErrorDetails(error),
    });
  }
}

async function safelyProcessMonitoringLog(
  createLog: () => MonitoringLog,
  requestUrl: string,
  requestId: string,
): Promise<void> {
  try {
    const log = createLog();

    await processMonitoringLog(log, requestUrl);
  } catch (error) {
    console.error("API MONITORING LOG CREATION FAILED:", {
      requestId,
      ...getSafeErrorDetails(error),
    });
  }
}

export async function monitorApi<T extends Response>(
  request: Request,
  handler: (operations: OperationRecorder) => Promise<T>,
): Promise<T> {
  const start = performance.now();
  const timestamp = Date.now();
  const requestId = crypto.randomUUID();

  // Extract caller identity once up front — cheap, header-only
  const caller = extractCallerInfo(request);

  let requestFingerprint = `MONITORING_BYPASS:${requestId}`;

  let duplicateInfo: {
    isDuplicate: boolean;
    duplicateOf?: string;
    duplicateCount: number;
  } = {
    isDuplicate: false,
    duplicateCount: 0,
  };

  try {
    const requestBody = await getRequestBody(request);

    requestFingerprint = createRequestFingerprint(request, requestBody);

    // Reserve the request only when fingerprint generation succeeds.
    duplicateInfo = await reserveRequest(
      requestId,
      requestFingerprint,
      timestamp,
    );
  } catch (error) {
    console.error("API MONITORING SETUP FAILED:", {
      requestId,
      ...getSafeErrorDetails(error),
    });
  }

  const operationTimings: OperationTiming[] = [];

  const operations: OperationRecorder = {
    measure: async <T>(
      name: string,
      operation: () => Promise<T>,
    ): Promise<T> => {
      const { result, timing } = await measureOperation(name, operation);

      operationTimings.push(timing);

      return result;
    },
  };

  const createLog = (
    status: number,
    duration: number,
    caughtError?: unknown,
  ): MonitoringLog => ({
    id: requestId,
    method: request.method,
    path: getSafeApiPath(request),
    status,
    duration,
    timestamp,
    userAgent:
      request.headers
        .get("user-agent")
        ?.replace(/[\r\n\t]/g, " ")
        .slice(0, 200) || undefined,
    requestFingerprint,
    isDuplicate: duplicateInfo.isDuplicate,
    duplicateOf: duplicateInfo.duplicateOf,
    duplicateCount: duplicateInfo.duplicateCount,
    operations: [...operationTimings],
    ip:       caller.ip,
    country:  caller.country,
    platform: caller.platform,
    device:   caller.device,
    browser:  caller.browser,
    // Capture error details when the handler threw
    errorType: caughtError instanceof Error
      ? caughtError.name.slice(0, 100)
      : caughtError !== undefined ? "UnknownError" : undefined,
    errorMessage: caughtError instanceof Error
      ? caughtError.message.slice(0, 300)
      : undefined,
  });

  let response: T;

  // Only the actual API handler belongs in this try/catch.
  try {
    response = await handler(operations);
  } catch (error) {
    const duration = Math.round(performance.now() - start);

    console.error("API MONITOR HANDLER ERROR:", {
      requestId,
      method: request.method,
      status: 500,
      duration,
      ...getSafeErrorDetails(error),
    });

    await safelyProcessMonitoringLog(
      () => createLog(500, duration, error),
      request.url,
      requestId,
    );

    // On a crash we must trigger the investigation synchronously before
    // re-throwing — on Vercel the fire-and-forget inside processMonitoringLog
    // gets killed when the function terminates after throw.
    try {
      const crashPath = getSafeApiPath(request);
      if (!crashPath.startsWith("/api/agent")) {
        const safeUrl = new URL(request.url);
        safeUrl.search = "";
        safeUrl.hash = "";
        await triggerAutomaticInvestigation(crashPath, safeUrl.toString());

        // Send crash notification email (fire-and-forget — must not delay response)
        void (async () => {
          try {
            const { sendNotification } = await import("@/agent/notification-service");
            void sendNotification({
              event: "server_crash",
              apiPath: crashPath,
              title: `Server crash on ${crashPath}`,
              detail: error instanceof Error
                ? `${error.name}: ${error.message.slice(0, 300)}`
                : "An unhandled exception was thrown.",
              link: `${process.env.BETTER_AUTH_URL ?? ""}/agent/logs`,
            });
          } catch { /* never crash */ }
        })();
      }
    } catch {
      // Investigation trigger must never affect the response.
    }

    // Preserve the original handler error.
    throw error;
  }

  const duration = Math.round(performance.now() - start);

  // Monitoring failures must not change the successful API response.
  await safelyProcessMonitoringLog(
    () => createLog(response.status, duration),
    request.url,
    requestId,
  );

  return response;
}


export function withApiMonitoring(
  handler: ApiRouteHandler,
): (
  request: Request,
  context?: unknown,
) => Promise<Response> {
  const wrappedHandler = async (
    request: Request,
    context?: unknown,
  ): Promise<Response> => {
    return monitorApi(request, (operations) =>
      Promise.resolve(handler(request, context, operations)),
    );
  };

  return wrappedHandler;
}

