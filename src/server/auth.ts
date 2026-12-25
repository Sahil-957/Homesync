import "server-only";
import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { cookies } from "next/headers";
import { db } from "@/server/db";
import { sendEmail } from "@/server/email";
import { env, features } from "@/server/env";
import { findUsableInvite } from "@/server/services/invites";

export const INVITE_COOKIE = "homesync.invite";

/** In "invite" mode the first person may sign up freely. Everyone after needs an invitation. */
export async function canSignUp(): Promise<boolean> {
  if (env.SIGNUP_MODE === "open") return true;
  if ((await db.user.count()) === 0) return true;
  const token = (await cookies()).get(INVITE_COOKIE)?.value;
  return Boolean(token && (await findUsableInvite(token)));
}

export const auth = betterAuth({
  appName: "HomeSync",
  baseURL: env.APP_URL,
  secret: env.AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),
  advanced: {
    cookiePrefix: "homesync",
    database: { generateId: () => randomUUID() },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 60 * 60,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Reset your HomeSync password",
        text: `Hello ${user.name},\n\nUse this link within one hour to choose a new password:\n${url}\n\nIf you did not ask for this, you can ignore this email.`,
      });
    },
  },
  socialProviders: features.google
    ? { google: { clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET! } }
    : undefined,
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  rateLimit: {
    enabled: env.NODE_ENV === "production",
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 8 },
      "/sign-up/email": { window: 3600, max: 10 },
      "/request-password-reset": { window: 3600, max: 5 },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          if (!(await canSignUp())) {
            throw new APIError("FORBIDDEN", {
              message: "Sign-up is by invitation. Ask a household member to send you an invite link.",
            });
          }
          return { data: user };
        },
      },
    },
  },
  plugins: [nextCookies()],
});
