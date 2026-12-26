import { Logo } from "@/components/app/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-tint-blue">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
        <Logo className="mb-6 self-center text-xl" />
        <div className="rounded-2xl bg-card px-5 py-7 shadow-card sm:px-8 sm:py-8 [&_[type=submit]]:h-11 [&_[type=submit]]:flex-1">{children}</div>
      </main>
    </div>
  );
}
