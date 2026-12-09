import "server-only";

export type NotificationEvent =
  | "critical_issue"
  | "server_crash"
  | "security_alert"
  | "investigation_complete";

export type NotificationPayload = {
  event: NotificationEvent;
  apiPath: string;
  title: string;
  detail: string;
  link?: string;
};

function getEmailHtml(payload: NotificationPayload): string {
  const badgeColor =
    payload.event === "security_alert"
      ? "#dc2626"
      : payload.event === "server_crash"
        ? "#b91c1c"
        : payload.event === "critical_issue"
          ? "#d97706"
          : "#2563eb";

  const badge =
    payload.event === "security_alert"
      ? "🔐 Security Alert"
      : payload.event === "server_crash"
        ? "🔴 Server Crash"
        : payload.event === "critical_issue"
          ? "⚠️ Critical Issue"
          : "✅ Investigation Complete";

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="font-family:system-ui,sans-serif;background:#f8fafc;margin:0;padding:24px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:${badgeColor};padding:20px 24px;">
      <p style="margin:0;color:#fff;font-size:18px;font-weight:700;">${badge}</p>
    </div>
    <div style="padding:24px;">
      <h2 style="margin:0 0 8px;font-size:16px;color:#0f172a;">${payload.title}</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#64748b;font-family:monospace;background:#f1f5f9;padding:8px 12px;border-radius:6px;">${payload.apiPath}</p>
      <p style="margin:0 0 20px;font-size:14px;color:#334155;line-height:1.6;">${payload.detail}</p>
      ${payload.link ? `<a href="${payload.link}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">View in Dashboard →</a>` : ""}
    </div>
    <div style="border-top:1px solid #e2e8f0;padding:16px 24px;background:#f8fafc;">
      <p style="margin:0;font-size:12px;color:#94a3b8;">API Monitor Agent • ${new Date().toUTCString()}</p>
    </div>
  </div>
</body>
</html>`;
}

export async function sendNotification(payload: NotificationPayload): Promise<{ sent: boolean; error?: string }> {
  const smtpHost     = process.env.SMTP_HOST;
  const smtpPort     = Number(process.env.SMTP_PORT ?? 587);
  const smtpUser     = process.env.SMTP_USER;
  const smtpPass     = process.env.SMTP_PASS;
  const notifyEmail  = process.env.NOTIFY_EMAIL;

  if (!smtpHost || !smtpUser || !smtpPass || !notifyEmail) {
    // Email not configured — log but don't crash
    console.log("NOTIFICATION SKIPPED: SMTP not configured.", { event: payload.event, apiPath: payload.apiPath });
    return { sent: false, error: "SMTP not configured" };
  }

  try {
    // Dynamic import — nodemailer is optional
    const nodemailer = await import("nodemailer").catch(() => null);
    if (!nodemailer) {
      return { sent: false, error: "nodemailer not installed" };
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });

    const subject =
      payload.event === "security_alert"   ? `🔐 Security Alert: ${payload.apiPath}`
      : payload.event === "server_crash"   ? `🔴 Server Crash: ${payload.apiPath}`
      : payload.event === "critical_issue" ? `⚠️ Critical Issue: ${payload.apiPath}`
      : `✅ Investigation Complete: ${payload.apiPath}`;

    await transporter.sendMail({
      from: `"API Monitor Agent" <${smtpUser}>`,
      to: notifyEmail,
      subject,
      html: getEmailHtml(payload),
    });

    console.log("NOTIFICATION SENT:", { event: payload.event, to: notifyEmail });
    return { sent: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Unknown error";
    console.error("NOTIFICATION FAILED:", { error });
    return { sent: false, error };
  }
}
