/**
 * Demo API: Payment Gateway Integration
 *
 * ⚠️  SECURITY VULNERABILITY DEMO — FOR CLIENT PRESENTATION ONLY ⚠️
 *
 * Public — no auth required. Monitored by the AI agent.
 * The hardcoded credentials below demonstrate what the agent detects.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import type { OperationRecorder } from "@/agent/runtime/api-monitor";

// 🚨 CRITICAL SECURITY ISSUE: Hardcoded API credentials in source code.
// DEMO NOTE: intentionally hardcoded to demonstrate the vulnerability.
const STRIPE_SECRET_KEY        = "stripe_secret_DEMO_hardcoded_do_not_do_this_in_real_code";
const STRIPE_PUBLISHABLE_KEY   = "stripe_pub_DEMO_hardcoded_do_not_do_this_in_real_code";
const PAYMENT_WEBHOOK_SECRET   = "webhook_secret_DEMO_hardcoded_do_not_do_this";
const INTERNAL_BILLING_API_KEY = "billing_api_key_DEMO_hardcoded_do_not_do_this";

async function charge(amount: number, currency: string, token: string, key: string, ms: number) {
  void amount; void currency; void token; void key;
  await new Promise((r) => setTimeout(r, ms));
  return { chargeId: `ch_demo_${Math.random().toString(36).slice(2, 10)}`, status: "succeeded" };
}

async function validateWebhook(payload: string, sig: string, secret: string, ms: number) {
  void payload; void sig; void secret;
  await new Promise((r) => setTimeout(r, ms));
  return true;
}

async function fetchBilling(customerId: string, key: string, ms: number) {
  void customerId; void key;
  await new Promise((r) => setTimeout(r, ms));
  return { customerId, plan: "pro", balance: 4900 };
}

async function handlePayments(request: Request, operations: OperationRecorder | undefined): Promise<NextResponse> {
  const url      = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";

  let body: { amount?: number; currency?: string; cardToken?: string; customerId?: string } = {};
  try { body = await request.clone().json() as typeof body; } catch { /* use defaults */ }

  const amount     = body.amount     ?? 4900;
  const currency   = body.currency   ?? "usd";
  const cardToken  = body.cardToken  ?? "tok_demo_visa";
  const customerId = body.customerId ?? "cus_demo_123";

  if (scenario === "slow") {
    const billing = await operations!.measure("billing.record.fetch",
      async () => fetchBilling(customerId, INTERNAL_BILLING_API_KEY, 400));
    await operations!.measure("stripe.webhook.validate",
      async () => validateWebhook(JSON.stringify(body), "sig_demo", PAYMENT_WEBHOOK_SECRET, 200));
    const c = await operations!.measure("stripe.charge.create",
      async () => charge(amount, currency, cardToken, STRIPE_SECRET_KEY, 4800));
    return NextResponse.json({ success: true, charge: c, customerId, billing, currency, amountCents: amount });
  }

  if (scenario === "failure") {
    await operations!.measure("billing.record.fetch",
      async () => fetchBilling(customerId, INTERNAL_BILLING_API_KEY, 150));
    await operations!.measure("stripe.charge.create",
      async () => charge(amount, currency, cardToken, STRIPE_SECRET_KEY, 300));
    return NextResponse.json(
      { success: false, message: "Payment processor rejected: API rate limit exceeded. Hardcoded key may be leaked externally.", code: "rate_limit_exceeded" },
      { status: 429 },
    );
  }

  if (scenario === "auth-abuse") {
    for (let i = 0; i < 3; i++) {
      await operations!.measure(`stripe.charge.unauthorised_attempt_${i + 1}`,
        async () => charge(99999, currency, "tok_stolen", STRIPE_SECRET_KEY, 180));
    }
    return NextResponse.json(
      { success: false, message: "Suspicious activity: multiple unauthorised charge attempts on same API key from different IPs. Key may be compromised.", code: "key_abuse_detected" },
      { status: 403 },
    );
  }

  // normal
  const billing = await operations!.measure("billing.record.fetch",
    async () => fetchBilling(customerId, INTERNAL_BILLING_API_KEY, 60));
  const c = await operations!.measure("stripe.charge.create",
    async () => charge(amount, currency, cardToken, STRIPE_SECRET_KEY, 320));

  void STRIPE_PUBLISHABLE_KEY; // referenced so scanner detects it too
  return NextResponse.json({ success: true, charge: c, customerId, billing, currency, amountCents: amount });
}

export const GET  = withApiMonitoring(async (req, _ctx, ops) => handlePayments(req, ops));
export const POST = withApiMonitoring(async (req, _ctx, ops) => handlePayments(req, ops));
