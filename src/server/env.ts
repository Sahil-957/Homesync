import "server-only";
import { z } from "zod";

const blankToUndefined = (value: unknown) => (value === "" ? undefined : value);
const optional = z.preprocess(blankToUndefined, z.string().optional());

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  APP_URL: z.preprocess(
    (value) =>
      value ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined),
    z.url("APP_URL must be the full address of the app, for example https://homesync.example.com"),
  ),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  SIGNUP_MODE: z.preprocess(blankToUndefined, z.enum(["open", "invite"]).default("invite")),
  CRON_SECRET: optional,
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  STORAGE_DRIVER: z.preprocess(blankToUndefined, z.enum(["local", "s3"]).default("local")),
  STORAGE_LOCAL_DIR: z.preprocess(blankToUndefined, z.string().default(".local/uploads")),
  S3_ENDPOINT: optional,
  S3_REGION: optional,
  S3_BUCKET: optional,
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
  MAX_UPLOAD_MB: z.preprocess(blankToUndefined, z.coerce.number().min(1).max(50).default(4)),
  RESEND_API_KEY: optional,
  EMAIL_FROM: optional,
  VAPID_PUBLIC_KEY: optional,
  VAPID_PRIVATE_KEY: optional,
  VAPID_SUBJECT: optional,
  VERCEL: optional,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n");
  throw new Error(`Environment configuration is incomplete. See .env.example.\n${problems}`);
}

export const env = parsed.data;

export const features = {
  google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  push: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT),
  email: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
  // Serverless disks are wiped between requests, so local storage would lose files there.
  storage:
    env.STORAGE_DRIVER === "s3"
      ? Boolean(env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY)
      : !env.VERCEL,
};
