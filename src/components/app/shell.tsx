"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Check, ChevronsUpDown, LayoutDashboard, LogOut, Menu, Plus, Receipt, Settings, UserRoundCheck } from "lucide-react";
import { cn } from "cn";
import { INK, TINT, type Hue } from "@/components/app/hues";
import { Logo, LogoMark } from "@/components/app/logo";
import { NAV, QUICK_ACTIONS, TOOLS, type NavItem } from "@/components/app/nav-items";
import { IconTile } from "@/components/app/primitives";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";
import { unsubscribeFromPush } from "@/lib/push-client";
import { removePushSubscription, switchHousehold } from "@/server/actions/household";

type Props = {
  user: { name: string; email: string; hue: Hue };
  household: { id: string; name: string };
  households: { id: string; name: string }[];
  unread: number;
  children: ReactNode;
};

const isOn = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
/** The detailed kitchen pages belong to Kitchen in the menu. */
const isActive = (pathname: string, href: string) => isOn(pathname, href) || (href === "/kitchen" && TOOLS.some((t) => isOn(pathname, t.href)));

export function Shell({ user, household, households, unread, children }: Props) {
  const pathname = usePathname();

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
  }, []);

  return (
    <div className="min-h-dvh lg:pl-60 print:pl-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2 focus:shadow">
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r bg-card lg:flex print:hidden">
        <Link href="/dashboard" className="flex h-15 shrink-0 items-center px-5 outline-none focus-visible:underline">
          <Logo />
        </Link>
        <nav aria-label="Main" className="flex-1 space-y-4 overflow-y-auto px-3 pt-1 pb-6">
          {NAV.map((group, index) => (
            <div key={group.label ?? index}>
              {group.label && <p className="mb-1 px-2.5 text-[0.75rem] font-medium text-muted-foreground">{group.label}</p>}
              <ul className="space-y-px">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <NavLink {...item} active={isActive(pathname, item.href)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-card px-4 sm:px-6 lg:h-15 lg:bg-background/90 lg:px-8 lg:backdrop-blur-sm print:hidden">
        <LogoMark className="mr-0.5 lg:hidden" />
        <HouseholdName household={household} households={households} />
        <div className="ml-auto flex items-center gap-1.5">
          <QuickAdd trigger={<Button variant="outline" className="hidden bg-card lg:inline-flex"><Plus className="text-primary" /> Quick add</Button>} />
          <Button asChild variant="ghost" size="icon" className="relative">
            <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
              <Bell className="size-4.5" />
              {unread > 0 && (
                <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.62rem] font-semibold text-white tabular-nums ring-2 ring-card lg:ring-background">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
          </Button>
          <UserMenu user={user} />
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl space-y-5 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pt-7 lg:pb-12 print:max-w-none print:p-0">
        {children}
      </main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-safe lg:hidden print:hidden">
        <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center">
          <BottomLink href="/dashboard" label="Home" icon={LayoutDashboard} active={isActive(pathname, "/dashboard")} />
          <BottomLink href="/expenses" label="Expenses" icon={Receipt} active={isActive(pathname, "/expenses")} />
          <QuickAdd
            trigger={
              <button type="button" aria-label="Quick add" className="mx-auto grid size-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/30 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-primary/85">
                <Plus className="size-6" />
              </button>
            }
          />
          <BottomLink href="/maid" label="Maid" icon={UserRoundCheck} active={isActive(pathname, "/maid")} />
          <MoreMenu pathname={pathname} />
        </div>
      </nav>
    </div>
  );
}

function NavLink({ href, label, icon: Icon, hue, active }: NavItem & { active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[0.86rem] text-secondary-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
        active && ["font-semibold", TINT[hue]],
      )}
    >
      <Icon className={cn("size-4.5", INK[hue])} aria-hidden />
      {label}
    </Link>
  );
}

function BottomLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Plus; active: boolean }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex h-full flex-col items-center justify-center gap-1 text-[0.7rem] text-muted-foreground", active && "font-medium text-primary")}>
      <Icon className="size-5" aria-hidden />
      {label}
    </Link>
  );
}

function QuickAdd({ trigger }: { trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby={undefined} className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Quick add</DialogTitle>
        </DialogHeader>
        <ul className="overflow-y-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {QUICK_ACTIONS.map(({ href, label, icon, hue }) => (
            <li key={href}>
              <Link href={href} onClick={() => setOpen(false)} className="flex h-12 items-center gap-3 rounded-lg px-3 outline-none hover:bg-muted focus-visible:bg-muted">
                <IconTile icon={icon} hue={hue} />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function MoreMenu({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className="flex h-full flex-col items-center justify-center gap-1 text-[0.7rem] text-muted-foreground">
          <Menu className="size-5" aria-hidden />
          More
        </button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>All sections</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 overflow-y-auto px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {NAV.filter((g) => g.label).map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 text-[0.78rem] font-medium text-muted-foreground">{group.label}</p>
              <ul className="grid grid-cols-2 gap-2">
                {group.items.map(({ href, label, icon, hue }) => (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={() => setOpen(false)}
                      aria-current={isActive(pathname, href) ? "page" : undefined}
                      className={cn("flex h-13 items-center gap-2.5 rounded-xl border px-2", isActive(pathname, href) && "border-primary/50 bg-muted font-medium")}
                    >
                      <IconTile icon={icon} hue={hue} />
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HouseholdName({ household, households }: Pick<Props, "household" | "households">) {
  if (households.length < 2) return <p className="truncate font-medium">{household.name}</p>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="-ml-2 min-w-0">
          <span className="truncate">{household.name}</span>
          <ChevronsUpDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Switch household</DropdownMenuLabel>
        {households.map((h) => (
          <DropdownMenuItem key={h.id} onSelect={() => switchHousehold(h.id)}>
            <Check className={cn(h.id !== household.id && "invisible")} />
            {h.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user }: Pick<Props, "user">) {
  const router = useRouter();
  const initials = user.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Your account" className={cn("ml-1 grid size-9 place-items-center rounded-full text-[0.78rem] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50", TINT[user.hue])}>
          {initials}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate font-medium text-foreground">{user.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={async () => {
            // A shared device should stop receiving this person's reminders.
            const endpoint = await unsubscribeFromPush().catch(() => null);
            if (endpoint) await removePushSubscription({ endpoint });
            await authClient.signOut();
            router.replace("/login");
            router.refresh();
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
