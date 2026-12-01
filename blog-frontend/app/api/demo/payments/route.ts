/**
 * Demo API: Payment Gateway Integration
 *
 * ⚠️  SECURITY VULNERABILITY DEMO — FOR CLIENT PRESENTATION ONLY ⚠️
 *
 * This file intentionally contains hardcoded API credentials to demonstrate
 * what the AI agent detects as a critical security issue.
 *
 * In real production code, API keys must NEVER be hardcoded.
 * They must be stored in environment variables or a secrets manager.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import { authorizeAdminApi } from "@/auth/guards";
import type { OperationRecorder } from "@/agent/runtime/api-monitor";

// ─────────────────────────────────────────────────────────────────────────────
// 🚨 CRITICAL SECURITY ISSUE: Hardcoded API credentials
//    These keys are exposed in source code and version control.
//    Anyone with repo access can extract and abuse these credentials to:
//      • Process fraudulent charges
//      • Issue refunds to attacker-controlled accounts
//      • Exhaust API rate limits and cause service disruption
// ─────────────────────────────────────────────────────────────────────────────

// DEMO NOTE: These are intentionally hardcoded to show the vulnerability.
// In real code, these must be in environment variables — never in source.
const STRIPE_SECRET_KEY = "stripe_secret_DEMO_hardcoded_do_not_do_this_in_real_code";
const STRIPE_PUBLISHABLE_KEY = "stripe_pub_DEMO_hardcoded_do_not_do_this_in_real_code";
const PAYMENT_WEBHOOK_SECRET = "webhook_secret_DEMO_hardcoded_do_not_do_this";
const INTERNAL_BILLING_API_KEY = "billing_api_key_DEMO_hardcoded_do_not_do_this";

async function chargeCard(amount: number, currency: string, cardToken: string, apiKey: string, ms: number) {
  void apiKey; void cardToken; void amount; void currency;
  await new Promise((r) => setTimeout(r, ms));
  return { chargeId: `ch_demo_${Math.random().toString(36).slice(2, 10)}`, status: "succeeded" };
}

async function validateWebhookSignature(payload: string, signature: string, secret: string, ms: number) {
  void payload; void signature; void secret;
  await new Promise((r) => setTimeout(r, ms));
  return true;
}

async function fetchBillingRecord(customerId: string, apiKey: string, ms: number) {
  void apiKey; void customerId;
  await new Promise((r) => setTimeout(r, ms));
  return { customerId, plan: "pro", balance: 4900 };
}

// Core handler — shared by GET and POST so both work from browser + Postman
async function handlePayments(request: Request, operations: OperationRecorder | undefined): Promise<NextResponse> {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  const url = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";

  let body: { amount?: number; currency?: string; cardToken?: string; customerId?: string } = {};
  try { body = await request.clone().json() as typeof body; } catch { /* use defaults */ }

  const amount     = body.amount     ?? 4900;
  const currency   = body.currency   ?? "usd";
  const cardToken  = body.cardToken  ?? "tok_demo_visa";
  const customerId = body.customerId ?? "cus_demo_123";

  try {
    if (scenario === "slow") {
      const billing = await operations!.measure("billing.record.fetch",
        async () => fetchBillingRecord(customerId, INTERNAL_BILLING_API_KEY, 400));

      await operations!.measure("stripe.webhook.validate",
        async () => validateWebhookSignature(JSON.stringify(body), "sig_demo", PAYMENT_WEBHOOK_SECRET, 200));

      // No timeout on this call — attacker can abuse to hold connections open
      const charge = await operations!.measure("stripe.charge.create",
        async () => chargeCard(amount, currency, cardToken, STRIPE_SECRET_KEY, 4800));

      return NextResponse.json({ success: true, charge, customerId, billing, currency, amountCents: amount });
    }

    if (scenario === "failure") {
      await operations!.measure("billing.record.fetch",
        async () => fetchBillingRecord(customerId, INTERNAL_BILLING_API_KEY, 150));

      await operations!.measure("stripe.charge.create",
        async () => chargeCard(amount, currency, cardToken, STRIPE_SECRET_KEY, 300));

      // Leaked key causes rate-limit breach — Stripe rejects with 429
      return NextResponse.json(
        { success: false, message: "Payment processor rejected: API rate limit exceeded. Hardcoded key may be leaked externally.", code: "rate_limit_exceeded" },
        { status: 429 },
      );
    }

    if (scenario === "auth-abuse") {
      for (let i = 0; i < 3; i++) {
        await operations!.measure(`stripe.charge.unauthorised_attempt_${i + 1}`,
          async () => chargeCard(99999, currency, "tok_stolen", STRIPE_SECRET_KEY, 180));
      }
      return NextResponse.json(
        { success: false, message: "Suspicious activity: multiple unauthorised charge attempts on same API key from different IPs. Key may be compromised.", code: "key_abuse_detected" },
        { status: 403 },
      );
    }

    // Normal
    const billing = await operations!.measure("billing.record.fetch",
      async () => fetchBillingRecord(customerId, INTERNAL_BILLING_API_KEY, 60));

    const charge = await operations!.measure("stripe.charge.create",
      async () => chargeCard(amount, currency, cardToken, STRIPE_SECRET_KEY, 320));

    return NextResponse.json({ success: true, charge, customerId, billing, currency, amountCents: amount });

  } catch {
    return NextResponse.json({ success: false, message: "Payment processing failed" }, { status: 500 });
  }
}

// GET — allows testing directly from browser address bar
export const GET = withApiMonitoring(async (request, _ctx, operations) => {
  return handlePayments(request, operations);
});

// POST — standard API usage from Postman / frontend
export const POST = withApiMonitoring(async (request, _ctx, operations) => {
  return handlePayments(request, operations);
});
