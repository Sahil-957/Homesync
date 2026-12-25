import "server-only";
import { env, features } from "@/server/env";

/** Sends through Resend when configured. In development the message is printed instead. */
export async function sendEmail(message: { to: string; subject: string; text: string }): Promise<void> {
  if (!features.email) {
    if (env.NODE_ENV === "development") console.info(`[email not configured] ${message.subject}\n${message.text}`);
    else console.warn("An email was requested but RESEND_API_KEY and EMAIL_FROM are not set.");
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: message.to, subject: message.subject, text: message.text }),
  });
  if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
}
