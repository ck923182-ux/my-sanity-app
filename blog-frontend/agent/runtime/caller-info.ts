/**
 * Extracts caller identity from an incoming request:
 * IP address, platform, device type, and browser.
 *
 * Uses request headers only — no external service required.
 * Vercel sets x-forwarded-for; local dev uses socket address fallback.
 */

export type CallerInfo = {
  ip: string;
  country: string;
  platform: string;
  device: string;
  browser: string;
};

// ── IP extraction ──────────────────────────────────────────────────────────

function extractIp(request: Request): string {
  // Vercel / proxies set this header
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0].trim();
    if (first) return first;
  }

  // Vercel edge also sets this
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();

  // Cloudflare
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim();

  return "unknown";
}

// ── Country ────────────────────────────────────────────────────────────────

function extractCountry(request: Request): string {
  // Vercel adds this automatically on deployments
  const country = request.headers.get("x-vercel-ip-country");
  if (country) return country.trim();

  // Cloudflare
  const cfCountry = request.headers.get("cf-ipcountry");
  if (cfCountry && cfCountry !== "XX") return cfCountry.trim();

  return "unknown";
}

// ── User-Agent parsing ─────────────────────────────────────────────────────

function parsePlatform(ua: string): string {
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/windows nt/i.test(ua)) return "Windows";
  if (/macintosh|mac os x/i.test(ua)) return "macOS";
  if (/linux/i.test(ua)) return "Linux";
  if (/cros/i.test(ua)) return "ChromeOS";
  return "Unknown";
}

function parseDevice(ua: string): string {
  if (/iphone|android(?!.*tablet)|mobile|blackberry|opera mini/i.test(ua)) {
    return "Mobile";
  }
  if (/ipad|tablet|kindle|playbook/i.test(ua)) return "Tablet";
  return "Desktop";
}

function parseBrowser(ua: string): string {
  // Order matters — Edge contains "Chrome", Safari contains "Safari"
  if (/edg\//i.test(ua)) return "Edge";
  if (/opr\//i.test(ua)) return "Opera";
  if (/chrome\/[0-9]/i.test(ua) && !/chromium/i.test(ua)) return "Chrome";
  if (/firefox\//i.test(ua)) return "Firefox";
  if (/safari\//i.test(ua) && !/chrome/i.test(ua)) return "Safari";
  if (/msie|trident/i.test(ua)) return "IE";
  if (/curl\//i.test(ua)) return "curl";
  if (/postmanruntime/i.test(ua)) return "Postman";
  if (/insomnia/i.test(ua)) return "Insomnia";
  return "Unknown";
}

// ── Main export ────────────────────────────────────────────────────────────

export function extractCallerInfo(request: Request): CallerInfo {
  const ua = (request.headers.get("user-agent") ?? "").replace(/[\r\n\t]/g, " ");

  return {
    ip:       extractIp(request),
    country:  extractCountry(request),
    platform: parsePlatform(ua),
    device:   parseDevice(ua),
    browser:  parseBrowser(ua),
  };
}
