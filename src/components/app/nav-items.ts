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

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    label: "Money",
    items: [
      { href: "/expenses", label: "Expenses", icon: Receipt },
      { href: "/settlements", label: "Settlements", icon: HandCoins },
      { href: "/bills", label: "Bills", icon: ReceiptText },
      { href: "/rent", label: "Rent", icon: KeyRound },
      { href: "/budgets", label: "Budgets", icon: PiggyBank },
    ],
  },
  {
    label: "Kitchen",
    items: [
      { href: "/inventory", label: "Inventory", icon: Boxes },
      { href: "/purchases", label: "Purchases", icon: ShoppingBasket },
      { href: "/prices", label: "Prices", icon: Tags },
      { href: "/shopping", label: "Shopping lists", icon: ShoppingCart },
      { href: "/meals", label: "Meals", icon: CalendarDays },
    ],
  },
  {
    label: "Home",
    items: [
      { href: "/maid", label: "Maid", icon: UserRoundCheck },
      { href: "/maintenance", label: "Maintenance", icon: Wrench },
      { href: "/documents", label: "Documents", icon: FileText },
      { href: "/reports", label: "Reports", icon: BarChart3 },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export const QUICK_ACTIONS: NavItem[] = [
  { href: "/expenses?open=expense", label: "Add expense", icon: Receipt },
  { href: "/purchases/new", label: "Add grocery purchase", icon: ShoppingBasket },
  { href: "/inventory?open=stock", label: "Update inventory", icon: Boxes },
  { href: "/bills?open=bill", label: "Add bill", icon: ReceiptText },
  { href: "/maid", label: "Record attendance", icon: UserRoundCheck },
  { href: "/shopping?open=list", label: "Create shopping list", icon: ShoppingCart },
  { href: "/maintenance?open=task", label: "Add maintenance task", icon: Wrench },
];
