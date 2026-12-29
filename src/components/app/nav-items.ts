import {
  BarChart3,
  BookUser,
  Boxes,
  CalendarDays,
  FileText,
  HandCoins,
  LayoutDashboard,
  ListChecks,
  Milk,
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
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { Hue } from "./hues";

export type NavItem = { href: string; label: string; icon: LucideIcon; hue: Hue };

export const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, hue: "blue" }] },
  {
    label: "House",
    items: [
      { href: "/rent", label: "Rent", icon: KeyRound, hue: "violet" },
      { href: "/electricity", label: "Electricity", icon: Zap, hue: "orange" },
      { href: "/maid", label: "Maid", icon: UserRoundCheck, hue: "pink" },
      { href: "/meals", label: "Meals", icon: CalendarDays, hue: "orange" },
      { href: "/deliveries", label: "Deliveries", icon: Milk, hue: "blue" },
      { href: "/chores", label: "Chores", icon: ListChecks, hue: "green" },
      { href: "/maintenance", label: "Maintenance", icon: Wrench, hue: "cyan" },
      { href: "/contacts", label: "Contacts", icon: BookUser, hue: "violet" },
    ],
  },
  {
    label: "Money",
    items: [
      { href: "/expenses", label: "Expenses", icon: Receipt, hue: "blue" },
      { href: "/settlements", label: "Settlements", icon: HandCoins, hue: "green" },
      { href: "/bills", label: "Bills", icon: ReceiptText, hue: "orange" },
      { href: "/budgets", label: "Budgets", icon: PiggyBank, hue: "pink" },
      { href: "/reports", label: "Reports", icon: BarChart3, hue: "violet" },
    ],
  },
  {
    label: "Kitchen",
    items: [
      { href: "/inventory", label: "Inventory", icon: Boxes, hue: "cyan" },
      { href: "/purchases", label: "Purchases", icon: ShoppingBasket, hue: "green" },
      { href: "/prices", label: "Prices", icon: Tags, hue: "blue" },
      { href: "/shopping", label: "Shopping lists", icon: ShoppingCart, hue: "violet" },
    ],
  },
  {
    label: "Records",
    items: [
      { href: "/documents", label: "Documents", icon: FileText, hue: "blue" },
      { href: "/settings", label: "Settings", icon: Settings, hue: "slate" },
    ],
  },
];

/** `short` fits under an icon on the dashboard, which shows the first eight. */
export const QUICK_ACTIONS: (NavItem & { short: string })[] = [
  { href: "/expenses?open=expense", label: "Add expense", short: "Add expense", icon: Receipt, hue: "blue" },
  { href: "/maid", label: "Mark attendance", short: "Mark attendance", icon: UserRoundCheck, hue: "pink" },
  { href: "/electricity?open=reading", label: "Note electricity meter", short: "Note meter", icon: Zap, hue: "orange" },
  { href: "/meals", label: "Plan meals", short: "Plan meals", icon: CalendarDays, hue: "violet" },
  { href: "/bills?open=bill", label: "Add bill", short: "Add bill", icon: ReceiptText, hue: "orange" },
  { href: "/purchases/new", label: "Add grocery purchase", short: "Add groceries", icon: ShoppingBasket, hue: "green" },
  { href: "/inventory?open=stock", label: "Update inventory", short: "Update stock", icon: Boxes, hue: "cyan" },
  { href: "/chores?open=chore", label: "Add chore", short: "Add chore", icon: ListChecks, hue: "green" },
  { href: "/shopping?open=list", label: "Create shopping list", short: "New list", icon: ShoppingCart, hue: "violet" },
  { href: "/maintenance?open=task", label: "Add maintenance task", short: "Add repair", icon: Wrench, hue: "cyan" },
];
