import "server-only";

import { Resend } from "resend";

/**
 * Transactional email. Without RESEND_API_KEY the message is printed to the
 * server console instead of being dropped, so verification and invitation
 * links still work in local development.
 */

const apiKey = process.env.RESEND_API_KEY;
const from = process.env.EMAIL_FROM ?? "Ledgerly <no-reply@example.com>";
const resend = apiKey ? new Resend(apiKey) : null;

export interface EmailMessage {
  to: string | string[];
  cc?: string[];
  subject: string;
  heading: string;
  body: string;
  actionLabel?: string;
  actionUrl?: string;
  footnote?: string;
  attachments?: Array<{ filename: string; content: Buffer }>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderEmailHtml(message: EmailMessage): string {
  const action =
    message.actionUrl && message.actionLabel
      ? `<tr><td style="padding:8px 0 24px">
           <a href="${escapeHtml(message.actionUrl)}"
              style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;
                     padding:12px 22px;border-radius:8px;font-weight:600;font-size:15px">
             ${escapeHtml(message.actionLabel)}
           </a>
         </td></tr>
         <tr><td style="padding:0 0 8px;color:#64748b;font-size:13px;line-height:20px">
           Or paste this link into your browser:<br>
           <span style="color:#0f766e;word-break:break-all">${escapeHtml(message.actionUrl)}</span>
         </td></tr>`
      : "";

  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0"
             style="background:#ffffff;border-radius:14px;padding:32px;max-width:560px">
        <tr><td style="padding-bottom:20px;font-size:18px;font-weight:700;color:#0f766e">Ledgerly</td></tr>
        <tr><td style="font-size:21px;font-weight:650;color:#0f172a;padding-bottom:12px">${escapeHtml(message.heading)}</td></tr>
        <tr><td style="font-size:15px;line-height:24px;color:#334155;padding-bottom:24px">${escapeHtml(message.body)}</td></tr>
        ${action}
        ${message.footnote ? `<tr><td style="padding-top:16px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:12px;line-height:18px">${escapeHtml(message.footnote)}</td></tr>` : ""}
      </table>
    </td></tr>
  </table>
</body></html>`;
}

export async function sendEmail(message: EmailMessage): Promise<void> {
  if (!resend) {
    const recipients = Array.isArray(message.to) ? message.to.join(", ") : message.to;
    console.info(
      [
        "",
        "──────────────────────────────────────────────────────────",
        " EMAIL (RESEND_API_KEY not set — printed, not sent)",
        "──────────────────────────────────────────────────────────",
        ` To:      ${recipients}`,
        message.cc?.length ? ` Cc:      ${message.cc.join(", ")}` : "",
        ` Subject: ${message.subject}`,
        ` ${message.heading}`,
        ` ${message.body}`,
        message.actionUrl ? ` Link:    ${message.actionUrl}` : "",
        message.attachments?.length ? ` Attached: ${message.attachments.map((a) => `${a.filename} (${a.content.length} bytes)`).join(", ")}` : "",
        "──────────────────────────────────────────────────────────",
        "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
    return;
  }

  const { error } = await resend.emails.send({
    from,
    to: Array.isArray(message.to) ? message.to : [message.to],
    ...(message.cc?.length ? { cc: message.cc } : {}),
    subject: message.subject,
    html: renderEmailHtml(message),
    attachments: message.attachments?.map((a) => ({
      filename: a.filename,
      content: a.content,
    })),
  });

  if (error) {
    throw new Error(`Email delivery failed: ${error.message}`);
  }
}

/** For Settings → Email: whether delivery is live, and from which address. */
export function emailStatus(): { configured: boolean; from: string } {
  return { configured: !!resend, from };
}
