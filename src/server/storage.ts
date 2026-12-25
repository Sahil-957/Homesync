import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env, features } from "@/server/env";
import { DomainError } from "@/server/errors";

type UrlOptions = { fileName: string; mimeType: string; inline: boolean };

export interface StorageDriver {
  put(key: string, body: Buffer, mimeType: string): Promise<void>;
  remove(key: string): Promise<void>;
  /** A link that stops working after a few minutes. */
  signedUrl(key: string, options: UrlOptions): Promise<string>;
}

const URL_LIFETIME_SECONDS = 300;

export function contentDisposition({ fileName, inline }: Pick<UrlOptions, "fileName" | "inline">): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

// ── Local disk: development and self-hosting ──

const root = path.resolve(/* turbopackIgnore: true */ env.STORAGE_LOCAL_DIR);

function localPath(key: string): string {
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error("Storage key escapes the upload folder");
  return full;
}

function sign(payload: string): string {
  return createHmac("sha256", env.AUTH_SECRET).update(`local-file:${payload}`).digest("base64url");
}

const localDriver: StorageDriver = {
  async put(key, body) {
    const file = localPath(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body, { flag: "wx" });
  },
  async remove(key) {
    await rm(localPath(key), { force: true });
  },
  async signedUrl(key, options) {
    const payload = Buffer.from(
      JSON.stringify({ key, ...options, exp: Math.floor(Date.now() / 1000) + URL_LIFETIME_SECONDS }),
    ).toString("base64url");
    return `/api/files/local?token=${payload}.${sign(payload)}`;
  },
};

/** Verifies a local signed link and returns its file, or null if it is invalid or expired. */
export async function readLocalSigned(token: string): Promise<(UrlOptions & { body: Buffer }) | null> {
  if (env.STORAGE_DRIVER !== "local") return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as UrlOptions & { key: string; exp: number };
  if (data.exp < Date.now() / 1000) return null;
  try {
    return { ...data, body: await readFile(localPath(data.key)) };
  } catch {
    return null;
  }
}

// ── S3-compatible: Supabase Storage, Cloudflare R2, Neon Object Storage, AWS S3 ──

function createS3Driver(): StorageDriver {
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION ?? "auto",
    forcePathStyle: true,
    // The SDK's newer default checksums are not understood by every S3-compatible service.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID!, secretAccessKey: env.S3_SECRET_ACCESS_KEY! },
  });
  const Bucket = env.S3_BUCKET!;
  return {
    async put(Key, Body, ContentType) {
      await client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
    },
    async remove(Key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
    },
    async signedUrl(Key, options) {
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket,
          Key,
          ResponseContentType: options.mimeType,
          ResponseContentDisposition: contentDisposition(options),
        }),
        { expiresIn: URL_LIFETIME_SECONDS },
      );
    },
  };
}

let driver: StorageDriver | undefined;

export function storage(): StorageDriver {
  if (!features.storage) {
    throw new DomainError("STORAGE_NOT_CONFIGURED", "File storage is not set up yet, so files cannot be uploaded.");
  }
  driver ??= env.STORAGE_DRIVER === "s3" ? createS3Driver() : localDriver;
  return driver;
}
