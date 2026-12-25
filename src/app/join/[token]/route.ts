import { NextResponse, type NextRequest } from "next/server";
import { INVITE_COOKIE } from "@/server/auth";
import { getSessionUser } from "@/server/context";
import { env } from "@/server/env";

/** Keeps the invite in a private cookie while the person signs in or signs up. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const response = NextResponse.redirect(new URL((await getSessionUser()) ? "/onboarding" : "/register", env.APP_URL));
  if (/^[\w-]{20,100}$/.test(token)) {
    response.cookies.set(INVITE_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.APP_URL.startsWith("https"),
      path: "/",
      maxAge: 60 * 60 * 24,
    });
  }
  return response;
}
