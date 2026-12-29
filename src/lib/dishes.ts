import type { MEAL_TYPES } from "@/lib/constants";

/** Everyday dishes to pick from before a household has planned its own. */
export const COMMON_DISHES: Record<keyof typeof MEAL_TYPES, string[]> = {
  BREAKFAST: ["Poha", "Upma", "Idli sambar", "Dosa", "Aloo paratha", "Bread omelette", "Boiled eggs", "Besan chilla", "Tea", "Coffee"],
  LUNCH: ["Dal rice", "Chapati", "Rajma rice", "Chole", "Aloo gobi", "Bhindi fry", "Mixed vegetable", "Curd rice", "Egg curry", "Salad"],
  SNACKS: ["Tea", "Pakora", "Sandwich", "Maggi", "Sprouts chaat", "Bhel", "Fruit", "Popcorn"],
  DINNER: ["Dal tadka", "Jeera rice", "Chapati", "Khichdi", "Paneer curry", "Chicken curry", "Veg pulao", "Palak paneer", "Aloo matar", "Baingan bharta"],
};

/** Regular jobs to pick from when adding what a maid does. */
export const COMMON_JOBS = ["Wash dishes", "Sweep and mop", "Clean kitchen", "Dust furniture", "Clean bathroom", "Wash clothes", "Hang clothes", "Take out garbage"];
