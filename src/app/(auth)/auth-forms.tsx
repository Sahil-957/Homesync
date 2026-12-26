"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ActionForm, Field } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/action-result";
import { authClient } from "@/lib/auth-client";
import { acceptInvite, createHousehold } from "@/server/actions/household";

type AuthReply = { error: { message?: string; status?: number } | null };

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

function toResult({ error }: AuthReply, fallback: string): ActionResult {
  if (!error) return { ok: true, data: null };
  if (error.status === 429) return { ok: false, code: "RATE_LIMIT", error: "Too many attempts. Wait a minute and try again." };
  return { ok: false, code: "AUTH", error: error.message || fallback };
}

function missing(form: FormData, fields: Record<string, string>): ActionResult | null {
  const fieldErrors = Object.fromEntries(Object.entries(fields).filter(([key]) => !text(form, key)));
  const first = Object.values(fieldErrors)[0];
  return first ? { ok: false, code: "VALIDATION", error: first, fieldErrors } : null;
}

const passwordProblem = (password: string): ActionResult | null =>
  password.length < 10
    ? { ok: false, code: "VALIDATION", error: "Use at least 10 characters.", fieldErrors: { password: "Use at least 10 characters." } }
    : null;

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      {children && <p className="mt-1 text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

function GoogleButton({ label }: { label: string }) {
  return (
    <>
      <Button type="button" variant="outline" className="w-full bg-card" onClick={() => authClient.signIn.social({ provider: "google", callbackURL: "/dashboard", errorCallbackURL: "/login" })}>
        {label}
      </Button>
      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">or</div>
    </>
  );
}

export function LoginForm({ google, notice }: { google: boolean; notice?: string }) {
  const router = useRouter();
  return (
    <>
      <Heading title="Sign in" />
      {notice && <p className="mb-4 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground">{notice}</p>}
      {google && <GoogleButton label="Continue with Google" />}
      <ActionForm
        inDialog={false}
        submitLabel="Sign in"
        action={async (form) =>
          missing(form, { email: "Enter your email.", password: "Enter your password." }) ??
          toResult(await authClient.signIn.email({ email: text(form, "email"), password: String(form.get("password")) }), "Could not sign in.")
        }
        onSuccess={() => {
          router.replace("/dashboard");
          router.refresh();
        }}
      >
        <Field name="email" label="Email">
          <Input name="email" type="email" autoComplete="email" autoCapitalize="none" autoFocus />
        </Field>
        <Field name="password" label="Password">
          <Input name="password" type="password" autoComplete="current-password" />
        </Field>
      </ActionForm>
      <div className="mt-6 flex justify-between text-sm">
        <Link href="/forgot-password" className="text-primary hover:underline">
          Forgot password?
        </Link>
        <Link href="/register" className="text-primary hover:underline">
          Create an account
        </Link>
      </div>
    </>
  );
}

export function RegisterForm({ google, invitedTo }: { google: boolean; invitedTo?: string }) {
  const router = useRouter();
  const next = invitedTo ? "/onboarding" : "/dashboard";
  return (
    <>
      <Heading title="Create your account">
        {invitedTo ? `You’ve been invited to join ${invitedTo}.` : "Set up your household, then invite the people you live with."}
      </Heading>
      {google && <GoogleButton label="Sign up with Google" />}
      <ActionForm
        inDialog={false}
        submitLabel="Create account"
        action={async (form) =>
          missing(form, { name: "Enter your name.", email: "Enter your email." }) ??
          passwordProblem(String(form.get("password") ?? "")) ??
          toResult(
            await authClient.signUp.email({ name: text(form, "name"), email: text(form, "email"), password: String(form.get("password")) }),
            "Could not create the account.",
          )
        }
        onSuccess={() => {
          router.replace(next);
          router.refresh();
        }}
      >
        <Field name="name" label="Your name">
          <Input name="name" autoComplete="name" autoFocus maxLength={40} />
        </Field>
        <Field name="email" label="Email">
          <Input name="email" type="email" autoComplete="email" autoCapitalize="none" />
        </Field>
        <Field name="password" label="Password" hint="At least 10 characters.">
          <Input name="password" type="password" autoComplete="new-password" />
        </Field>
      </ActionForm>
      <p className="mt-6 text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}

export function ForgotPasswordForm({ emailReady }: { emailReady: boolean }) {
  const [sent, setSent] = useState(false);
  if (sent) {
    return (
      <Heading title="Check your email">
        If an account uses that address, a reset link is on its way. It works for one hour.
      </Heading>
    );
  }
  return (
    <>
      <Heading title="Reset your password">Enter your email and we’ll send you a link.</Heading>
      {!emailReady && (
        <p className="mb-4 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground">
          Email is not set up on this HomeSync yet, so a link cannot be sent. Whoever runs it can reset your password with the command in the README.
        </p>
      )}
      <ActionForm
        inDialog={false}
        submitLabel="Send reset link"
        action={async (form) =>
          missing(form, { email: "Enter your email." }) ??
          toResult(await authClient.requestPasswordReset({ email: text(form, "email"), redirectTo: "/reset-password" }), "Could not send the link.")
        }
        onSuccess={() => setSent(true)}
      >
        <Field name="email" label="Email">
          <Input name="email" type="email" autoComplete="email" autoCapitalize="none" autoFocus />
        </Field>
      </ActionForm>
      <Link href="/login" className="mt-6 inline-block text-sm text-primary hover:underline">
        Back to sign in
      </Link>
    </>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  return (
    <>
      <Heading title="Choose a new password">You’ll be signed out on your other devices.</Heading>
      <ActionForm
        inDialog={false}
        submitLabel="Save password"
        successMessage="Password changed. Sign in with it now."
        action={async (form) =>
          passwordProblem(String(form.get("password") ?? "")) ??
          toResult(await authClient.resetPassword({ token, newPassword: String(form.get("password")) }), "This link has expired. Ask for a new one.")
        }
        onSuccess={() => router.replace("/login")}
      >
        <Field name="password" label="New password" hint="At least 10 characters.">
          <Input name="password" type="password" autoComplete="new-password" autoFocus />
        </Field>
      </ActionForm>
    </>
  );
}

export function OnboardingForm({ name, invitedTo }: { name: string; invitedTo?: string }) {
  return invitedTo ? (
    <>
      <Heading title={`Join ${invitedTo}`}>You’ll see the same expenses, bills, groceries and plans as everyone else at home.</Heading>
      <ActionForm inDialog={false} submitLabel="Join household" action={acceptInvite}>
        <Field name="displayName" label="Your name in this household">
          <Input name="displayName" defaultValue={name} maxLength={40} autoFocus />
        </Field>
      </ActionForm>
    </>
  ) : (
    <>
      <Heading title="Set up your household">You can invite the others as soon as this is done.</Heading>
      <ActionForm inDialog={false} submitLabel="Create household" action={createHousehold}>
        <Field name="name" label="Household name">
          <Input name="name" placeholder="Flat 4B" maxLength={60} autoFocus />
        </Field>
        <Field name="displayName" label="Your name in this household">
          <Input name="displayName" defaultValue={name} maxLength={40} />
        </Field>
        <Field name="address" label="Address" optional>
          <Input name="address" autoComplete="street-address" />
        </Field>
      </ActionForm>
    </>
  );
}
