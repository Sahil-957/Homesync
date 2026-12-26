import {
  BarChart3,
  Boxes,
  CalendarDays,
  FileText,
  HandCoins,
  LayoutDashboard,
  PiggyBank,
  Receipt,
  ReceiptText,
  Settings,
  ShoppingBasket,
  ShoppingCart,
  UserRoundCheck,
  Wrench,
  KeyRound,
  Tags,
  type LucideIcon,
} from "lucide-react";
import type { Hue } from "./hues";

export type NavItem = { href: string; label: string; icon: LucideIcon; hue: Hue };

export const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, hue: "blue" }] },
  {
    label: "Money",
    items: [
      { href: "/expenses", label: "Expenses", icon: Receipt, hue: "blue" },
      { href: "/settlements", label: "Settlements", icon: HandCoins, hue: "green" },
      { href: "/bills", label: "Bills", icon: ReceiptText, hue: "orange" },
      { href: "/rent", label: "Rent", icon: KeyRound, hue: "violet" },
      { href: "/budgets", label: "Budgets", icon: PiggyBank, hue: "pink" },
    ],
  },
  {
    label: "Kitchen",
    items: [
      { href: "/inventory", label: "Inventory", icon: Boxes, hue: "cyan" },
      { href: "/purchases", label: "Purchases", icon: ShoppingBasket, hue: "green" },
      { href: "/prices", label: "Prices", icon: Tags, hue: "blue" },
      { href: "/shopping", label: "Shopping lists", icon: ShoppingCart, hue: "violet" },
      { href: "/meals", label: "Meals", icon: CalendarDays, hue: "orange" },
    ],
  },
  {
    label: "Home",
    items: [
      { href: "/maid", label: "Maid", icon: UserRoundCheck, hue: "pink" },
      { href: "/maintenance", label: "Maintenance", icon: Wrench, hue: "orange" },
      { href: "/documents", label: "Documents", icon: FileText, hue: "blue" },
      { href: "/reports", label: "Reports", icon: BarChart3, hue: "violet" },
      { href: "/settings", label: "Settings", icon: Settings, hue: "slate" },
    ],
  },
];

/** `short` fits under an icon on the dashboard. */
export const QUICK_ACTIONS: (NavItem & { short: string })[] = [
  { href: "/expenses?open=expense", label: "Add expense", short: "Add expense", icon: Receipt, hue: "blue" },
  { href: "/purchases/new", label: "Add grocery purchase", short: "Add groceries", icon: ShoppingBasket, hue: "green" },
  { href: "/inventory?open=stock", label: "Update inventory", short: "Update stock", icon: Boxes, hue: "cyan" },
  { href: "/bills?open=bill", label: "Add bill", short: "Add bill", icon: ReceiptText, hue: "orange" },
  { href: "/maid", label: "Record attendance", short: "Mark attendance", icon: UserRoundCheck, hue: "pink" },
  { href: "/shopping?open=list", label: "Create shopping list", short: "New list", icon: ShoppingCart, hue: "violet" },
  { href: "/maintenance?open=task", label: "Add maintenance task", short: "Add repair", icon: Wrench, hue: "orange" },
];
