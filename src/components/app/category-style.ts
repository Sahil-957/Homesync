import {
  Apple, Bath, Bean, Bug, Car, Carrot, Clapperboard, Coffee, Cookie, CupSoda, Droplets, Drumstick, FlameKindling, Flame, Gift, GraduationCap, Hammer, HeartPulse, KeyRound, Milk, Newspaper, Package, Paintbrush, Plane, ReceiptText,
  Shirt, ShoppingBag, ShoppingBasket, Smartphone, Soup, SprayCan, Tag, Truck, Tv, UserRoundCheck, UtensilsCrossed, WashingMachine, Wheat, Wifi, Wrench, Zap, type LucideIcon,
} from "lucide-react";
import type { Hue } from "./hues";

type Style = { icon: LucideIcon; hue: Hue };

/** Built-in expense and inventory categories, a person's own spending, bill types, repair types and meals. Each looks the same on every page. */
const STYLES: Record<string, Style> = {
  RENT: { icon: KeyRound, hue: "violet" },
  GROCERIES: { icon: ShoppingBasket, hue: "green" },
  ELECTRICITY: { icon: Zap, hue: "orange" },
  WATER: { icon: Droplets, hue: "cyan" },
  INTERNET: { icon: Wifi, hue: "blue" },
  GAS: { icon: Flame, hue: "orange" },
  SUBSCRIPTION: { icon: Tv, hue: "pink" },
  SALARY: { icon: UserRoundCheck, hue: "pink" },
  CLEANING: { icon: SprayCan, hue: "cyan" },
  SUPPLIES: { icon: Package, hue: "blue" },
  MAINTENANCE: { icon: Wrench, hue: "orange" },
  TRANSPORTATION: { icon: Car, hue: "violet" },
  OTHER: { icon: ReceiptText, hue: "slate" },

  TRANSPORT: { icon: Car, hue: "violet" },
  TRIP: { icon: Plane, hue: "blue" },
  FOOD: { icon: UtensilsCrossed, hue: "orange" },
  SHOPPING: { icon: ShoppingBag, hue: "pink" },
  HEALTH: { icon: HeartPulse, hue: "green" },
  PHONE: { icon: Smartphone, hue: "cyan" },
  FUN: { icon: Clapperboard, hue: "violet" },
  LEARNING: { icon: GraduationCap, hue: "blue" },
  GIFTS: { icon: Gift, hue: "pink" },

  GRAINS: { icon: Wheat, hue: "orange" },
  PULSES: { icon: Bean, hue: "pink" },
  OILS: { icon: Droplets, hue: "orange" },
  SPICES: { icon: FlameKindling, hue: "pink" },
  VEGETABLES: { icon: Carrot, hue: "green" },
  FRUITS: { icon: Apple, hue: "green" },
  DAIRY: { icon: Milk, hue: "blue" },
  MEAT: { icon: Drumstick, hue: "pink" },
  SNACKS: { icon: Cookie, hue: "pink" },
  BEVERAGES: { icon: CupSoda, hue: "violet" },
  BATHROOM: { icon: Bath, hue: "cyan" },
  HOUSEHOLD: { icon: Package, hue: "slate" },

  PLUMBING: { icon: Droplets, hue: "cyan" },
  ELECTRICAL: { icon: Zap, hue: "orange" },
  APPLIANCE: { icon: WashingMachine, hue: "violet" },
  CARPENTRY: { icon: Hammer, hue: "orange" },
  PAINTING: { icon: Paintbrush, hue: "pink" },
  PEST_CONTROL: { icon: Bug, hue: "green" },

  MILK: { icon: Milk, hue: "blue" },
  NEWSPAPER: { icon: Newspaper, hue: "slate" },
  TIFFIN: { icon: Soup, hue: "orange" },
  LAUNDRY: { icon: Shirt, hue: "violet" },
  DELIVERY: { icon: Truck, hue: "blue" },

  BREAKFAST: { icon: Coffee, hue: "orange" },
  LUNCH: { icon: Soup, hue: "green" },
  DINNER: { icon: UtensilsCrossed, hue: "violet" },
};

/** Categories people add themselves have no key and get a plain tag. */
export const categoryStyle = (key: string | null | undefined): Style => (key && STYLES[key]) || { icon: Tag, hue: "slate" };
export const taskStyle = (category: string): Style => categoryStyle(category === "OTHER" ? "MAINTENANCE" : category);

export const deliveryStyle = (kind: string): Style => categoryStyle(kind === "OTHER" ? "DELIVERY" : kind);

export const DOCUMENT_HUES: Record<string, Hue> = {
  RENT_AGREEMENT: "violet",
  ELECTRICITY_BILL: "orange",
  WATER_BILL: "cyan",
  INTERNET_BILL: "blue",
  GROCERY_RECEIPT: "green",
  SALARY_RECORD: "pink",
  APPLIANCE_WARRANTY: "violet",
  MAINTENANCE_RECEIPT: "orange",
  OTHER: "slate",
};
