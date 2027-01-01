import {
  BarChart3,
  BookUser,
  Boxes,
  CalendarDays,
  ChefHat,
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
  Wallet,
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
      { href: "/kitchen", label: "Kitchen", icon: ChefHat, hue: "green" },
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
    label: "Just you",
    items: [{ href: "/my-expenses", label: "My expenses", icon: Wallet, hue: "cyan" }],
  },
  {
    label: "Records",
    items: [
      { href: "/documents", label: "Documents", icon: FileText, hue: "blue" },
      { href: "/settings", label: "Settings", icon: Settings, hue: "slate" },
    ],
  },
];

/** Detailed kitchen pages, reached from the Kitchen page so the menu stays short. */
export const TOOLS: NavItem[] = [
  { href: "/inventory", label: "Inventory", icon: Boxes, hue: "cyan" },
  { href: "/purchases", label: "Itemised bills", icon: ShoppingBasket, hue: "green" },
  { href: "/prices", label: "Prices", icon: Tags, hue: "blue" },
  { href: "/shopping", label: "Shopping lists", icon: ShoppingCart, hue: "violet" },
];

/** `short` fits under an icon on the dashboard, which shows the first eight. */
export const QUICK_ACTIONS: (NavItem & { short: string })[] = [
  { href: "/expenses?open=expense", label: "Add house expense", short: "House expense", icon: Receipt, hue: "blue" },
  { href: "/my-expenses?open=mine", label: "Add my own expense", short: "My expense", icon: Wallet, hue: "cyan" },
  { href: "/maid", label: "Mark attendance", short: "Mark attendance", icon: UserRoundCheck, hue: "pink" },
  { href: "/electricity?open=reading", label: "Note electricity meter", short: "Note meter", icon: Zap, hue: "orange" },
  { href: "/meals", label: "Plan meals", short: "Plan meals", icon: CalendarDays, hue: "violet" },
  { href: "/kitchen?open=add", label: "Add to kitchen list", short: "Kitchen list", icon: ChefHat, hue: "green" },
  { href: "/kitchen?open=bought", label: "Bought groceries", short: "Bought food", icon: ShoppingBasket, hue: "cyan" },
  { href: "/bills?open=bill", label: "Add bill", short: "Add bill", icon: ReceiptText, hue: "orange" },
  { href: "/chores?open=chore", label: "Add chore", short: "Add chore", icon: ListChecks, hue: "green" },
  { href: "/maintenance?open=task", label: "Add maintenance task", short: "Add repair", icon: Wrench, hue: "cyan" },
];
