/** Labels for enum values. Shared by server and client code. */
export const PAYMENT_METHODS = {
  UPI: "UPI",
  CASH: "Cash",
  CREDIT_CARD: "Credit card",
  DEBIT_CARD: "Debit card",
  BANK_TRANSFER: "Bank transfer",
  OTHER: "Other",
} as const;

export const BILL_TYPES = {
  RENT: "Rent",
  ELECTRICITY: "Electricity",
  WATER: "Water",
  INTERNET: "Internet",
  GAS: "Gas cylinder",
  SUBSCRIPTION: "Subscription",
  OTHER: "Other",
} as const;

export const FREQUENCIES = {
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  BIMONTHLY: "Every 2 months",
  QUARTERLY: "Every 3 months",
  HALF_YEARLY: "Every 6 months",
  YEARLY: "Yearly",
} as const;

export const MOVEMENT_TYPES = {
  OPENING: "Opening stock",
  PURCHASE: "Purchase",
  PURCHASE_CORRECTION: "Purchase correction",
  ADDITION: "Added",
  CONSUMPTION: "Used",
  MEAL_CONSUMPTION: "Used in meal",
  WASTAGE: "Spoiled or wasted",
  RETURN: "Returned to store",
  ADJUSTMENT: "Count adjusted",
} as const;

export const ATTENDANCE = {
  PRESENT: "Present",
  ABSENT: "Absent",
  LEAVE: "Leave",
  HOLIDAY: "Holiday",
} as const;

/** The two visits that make up a day. */
export const VISITS = {
  MORNING: "Morning",
  EVENING: "Evening",
} as const;

export const MEAL_TYPES = {
  BREAKFAST: "Breakfast",
  LUNCH: "Lunch",
  DINNER: "Dinner",
  SNACKS: "Snacks",
} as const;

export const TASK_STATUSES = {
  PENDING: "Pending",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
} as const;

export const TASK_PRIORITIES = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
} as const;

export const MAINTENANCE_CATEGORIES = {
  PLUMBING: "Plumbing",
  ELECTRICAL: "Electrical",
  APPLIANCE: "Appliance",
  CARPENTRY: "Carpentry",
  PAINTING: "Painting",
  CLEANING: "Cleaning",
  PEST_CONTROL: "Pest control",
  OTHER: "Other",
} as const;

export const DOCUMENT_CATEGORIES = {
  RENT_AGREEMENT: "Rent agreement",
  ELECTRICITY_BILL: "Electricity bills",
  WATER_BILL: "Water bills",
  INTERNET_BILL: "Internet bills",
  GROCERY_RECEIPT: "Grocery receipts",
  SALARY_RECORD: "Maid salary records",
  APPLIANCE_WARRANTY: "Appliance warranties",
  MAINTENANCE_RECEIPT: "Maintenance receipts",
  OTHER: "Other documents",
} as const;

export const PER_DAY_BASIS = {
  CALENDAR_DAYS: "Days in the month",
  WORKING_DAYS: "Working days in the month",
  FIXED_30: "Fixed 30 days",
  FIXED_26: "Fixed 26 days",
} as const;

export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const EXPENSE_SOURCES = {
  MANUAL: "Added directly",
  PURCHASE: "Grocery purchase",
  BILL: "Bill payment",
  SALARY: "Maid salary",
  MAINTENANCE: "Maintenance",
  DELIVERY: "Delivery payment",
} as const;

/** What a person's own money went on. */
export const OWN_KINDS = {
  TRANSPORT: "Transport",
  TRIP: "Travel and stay",
  FOOD: "Eating out",
  SHOPPING: "Shopping",
  HEALTH: "Health",
  PHONE: "Phone and apps",
  FUN: "Fun",
  LEARNING: "Learning",
  GIFTS: "Gifts",
  OTHER: "Other",
} as const;

export const DELIVERY_KINDS = {
  MILK: "Milk",
  WATER: "Water cans",
  NEWSPAPER: "Newspaper",
  TIFFIN: "Tiffin",
  LAUNDRY: "Ironing or laundry",
  OTHER: "Something else",
} as const;

export const CHORE_FREQUENCIES = {
  DAILY: "Every day",
  WEEKLY: "Every week",
  FORTNIGHTLY: "Every 2 weeks",
  MONTHLY: "Every month",
  BIMONTHLY: "Every 2 months",
  QUARTERLY: "Every 3 months",
  HALF_YEARLY: "Every 6 months",
  YEARLY: "Every year",
  ONCE: "Just once",
} as const;

export const DEFAULT_EXPENSE_CATEGORIES: { key: string; name: string }[] = [
  { key: "RENT", name: "Rent" },
  { key: "GROCERIES", name: "Groceries" },
  { key: "ELECTRICITY", name: "Electricity" },
  { key: "WATER", name: "Water" },
  { key: "INTERNET", name: "Internet" },
  { key: "GAS", name: "Gas" },
  { key: "SUBSCRIPTION", name: "Subscriptions" },
  { key: "SALARY", name: "Maid salary" },
  { key: "CLEANING", name: "Cleaning" },
  { key: "SUPPLIES", name: "Household supplies" },
  { key: "MAINTENANCE", name: "Maintenance" },
  { key: "TRANSPORTATION", name: "Transportation" },
  { key: "OTHER", name: "Other" },
];

export const DEFAULT_INVENTORY_CATEGORIES: { key: string; name: string; isSupply?: boolean }[] = [
  { key: "GRAINS", name: "Rice and grains" },
  { key: "PULSES", name: "Pulses and lentils" },
  { key: "OILS", name: "Cooking oils" },
  { key: "SPICES", name: "Spices" },
  { key: "VEGETABLES", name: "Vegetables" },
  { key: "FRUITS", name: "Fruits" },
  { key: "DAIRY", name: "Dairy" },
  { key: "SNACKS", name: "Snacks" },
  { key: "BEVERAGES", name: "Beverages" },
  { key: "CLEANING", name: "Cleaning supplies", isSupply: true },
  { key: "BATHROOM", name: "Bathroom essentials", isSupply: true },
  { key: "HOUSEHOLD", name: "Other household items", isSupply: true },
];

export const DEFAULT_LOCATIONS = ["Kitchen shelf", "Refrigerator", "Freezer", "Store cupboard", "Bathroom", "Utility area"];
