import type { Metadata } from "next";
import { env, features } from "@/server/env";
import { ForgotPasswordForm } from "../auth-forms";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm emailReady={features.email || env.NODE_ENV === "development"} />;
}
