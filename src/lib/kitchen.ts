import { canConvert, convertMilli, formatQty, type UnitCode } from "@/lib/units";

export type Need = { name: string; quantity: number; unit: UnitCode };
type Food = Need & { also: string[] };
export type FoodGroup = { key: string; title: string; foods: Food[] };

/** Name, usual amount, unit, and other words people type for it. */
const food = (name: string, amount: number, unit: UnitCode, ...also: string[]): Food => ({ name, quantity: amount * 1000, unit, also });

/** What an Indian kitchen buys again and again. The keys match category icons. */
export const FOOD_GROUPS: FoodGroup[] = [
  {
    key: "VEGETABLES",
    title: "Vegetables",
    foods: [
      food("Onion", 1, "KG", "pyaz", "kanda"), food("Potato", 1, "KG", "aloo", "batata"), food("Tomato", 1, "KG", "tamatar"), food("Green chilli", 100, "G", "mirchi", "hari mirch", "chilli"),
      food("Coriander", 1, "PCS", "dhania", "kothimbir"), food("Ginger", 100, "G", "adrak"), food("Garlic", 100, "G", "lehsun", "lasun"), food("Lady finger", 0.5, "KG", "bhindi", "okra"),
      food("Cauliflower", 1, "PCS", "gobi", "phool gobi"), food("Cabbage", 1, "PCS", "patta gobi"), food("Spinach", 1, "PCS", "palak"), food("Brinjal", 0.5, "KG", "baingan"),
      food("Capsicum", 250, "G", "shimla mirch"), food("Carrot", 0.5, "KG", "gajar"), food("Green peas", 0.5, "KG", "matar", "peas"), food("Beans", 250, "G", "french beans"),
      food("Cucumber", 0.5, "KG", "kheera", "kakdi"), food("Lemon", 4, "PCS", "nimbu"),
    ],
  },
  {
    key: "DAIRY",
    title: "Milk, eggs and bread",
    foods: [
      food("Milk", 1, "L", "doodh"), food("Eggs", 12, "PCS", "anda", "ande"), food("Bread", 1, "PACK", "pav"), food("Curd", 500, "G", "dahi"),
      food("Paneer", 200, "G"), food("Butter", 1, "PACK"), food("Cheese", 1, "PACK"), food("Idli batter", 1, "PACK", "dosa batter"),
    ],
  },
  { key: "MEAT", title: "Chicken and fish", foods: [food("Chicken", 1, "KG", "murgh", "murgi"), food("Mutton", 0.5, "KG"), food("Fish", 0.5, "KG", "machli"), food("Prawns", 0.5, "KG")] },
  {
    key: "GRAINS",
    title: "Rice, dal and flour",
    foods: [
      food("Rice", 5, "KG", "chawal"), food("Atta", 5, "KG", "wheat flour"), food("Toor dal", 1, "KG", "dal", "arhar dal"), food("Moong dal", 1, "KG"), food("Rajma", 0.5, "KG"),
      food("Chickpeas", 0.5, "KG", "chole", "chana"), food("Poha", 0.5, "KG"), food("Rava", 0.5, "KG", "suji"), food("Besan", 0.5, "KG"), food("Maggi", 4, "PACK", "noodles"),
    ],
  },
  {
    key: "SPICES",
    title: "Oil, masala and tea",
    foods: [
      food("Cooking oil", 1, "L", "oil", "tel"), food("Ghee", 500, "ML"), food("Salt", 1, "KG", "namak"), food("Sugar", 1, "KG", "chini"), food("Tea", 250, "G", "chai", "chai patti"), food("Coffee", 1, "PACK"),
      food("Turmeric", 100, "G", "haldi"), food("Chilli powder", 100, "G", "lal mirch"), food("Jeera", 100, "G", "cumin"), food("Garam masala", 1, "PACK"),
    ],
  },
  { key: "FRUITS", title: "Fruit", foods: [food("Banana", 6, "PCS", "kela"), food("Apple", 0.5, "KG", "seb"), food("Orange", 1, "KG", "santra"), food("Papaya", 1, "PCS", "papita"), food("Pomegranate", 0.5, "KG", "anar")] },
  { key: "CLEANING", title: "Cleaning", foods: [food("Dishwash liquid", 1, "BOTTLE", "vim"), food("Scrubber", 1, "PCS"), food("Garbage bags", 1, "PACK"), food("Floor cleaner", 1, "BOTTLE", "phenyl", "lizol")] },
];

const FOODS = FOOD_GROUPS.flatMap((g) => g.foods);
/** The same word whether someone types "Tomatoes", "tomato" or "TOMATO ". */
const plain = (word: string) => word.trim().toLowerCase().replace(/\s+/g, " ").replace(/oes$/, "o").replace(/([^s])s$/, "$1");
const BY_WORD = new Map(FOODS.flatMap((f) => [f.name, ...f.also].map((word) => [plain(word), f] as const)));
export const knownFood = (name: string): Need | undefined => BY_WORD.get(plain(name));
/** "Onions" is Onion and "wheat flour" is Atta, so nothing is listed twice under two names. */
const canon = (name: string) => plain(knownFood(name)?.name ?? name);
export const sameFood = (a: string, b: string) => canon(a) === canon(b);

/** Adding something already listed keeps the larger amount. In another measure, such as packets for grams, the new one counts. */
export function raise(current: Pick<Need, "quantity" | "unit">, need: Pick<Need, "quantity" | "unit">): Pick<Need, "quantity" | "unit"> {
  if (!canConvert(need.unit, current.unit)) return { quantity: need.quantity, unit: need.unit };
  return { quantity: Math.max(current.quantity, convertMilli(need.quantity, need.unit, current.unit)), unit: current.unit };
}

const UNIT_WORDS: Record<string, UnitCode> = {
  kg: "KG", kgs: "KG", kilo: "KG", kilos: "KG", g: "G", gm: "G", gms: "G", gram: "G", grams: "G", l: "L", ltr: "L", litre: "L", litres: "L", liter: "L", liters: "L", ml: "ML",
  pc: "PCS", pcs: "PCS", piece: "PCS", pieces: "PCS", dozen: "DOZEN", pack: "PACK", packs: "PACK", packet: "PACK", packets: "PACK", pkt: "PACK", bottle: "BOTTLE", bottles: "BOTTLE", box: "BOX", boxes: "BOX",
};
const AMOUNT = String.raw`(\d{1,5}(?:\.\d{1,3})?)`;
const FIRST = new RegExp(`^${AMOUNT}\\s*(?:(${Object.keys(UNIT_WORDS).join("|")})\\s+)?(?<=\\s)(.+)$`, "i");
const LAST = new RegExp(`^(.+?)\\s+${AMOUNT}\\s*(${Object.keys(UNIT_WORDS).join("|")})?$`, "i");

/** Reads "onion 2 kg", "2 kg onion", "half kg paneer" or just "milk". Without an amount, the usual one is used. */
export function parseNeed(text: string): Need | null {
  const line = text.trim().replace(/\s+/g, " ").replace(/^(?:half|1\/2)\b/i, "0.5").replace(/\b(?:half|1\/2)(?= [a-z]+$)/i, "0.5");
  if (!line) return null;
  const first = FIRST.exec(line);
  const last = first ? null : LAST.exec(line);
  const typed = first ? { amount: first[1], unit: first[2], name: first[3] } : last ? { amount: last[2], unit: last[3], name: last[1] } : { amount: undefined, unit: undefined, name: line };
  const known = knownFood(typed.name);
  const name = known?.name ?? typed.name[0].toUpperCase() + typed.name.slice(1, 80);
  const quantity = Math.round(Number(typed.amount ?? 0) * 1000);
  const usual = known?.unit ?? "PCS";
  if (!quantity) return { name, quantity: known?.quantity ?? 1000, unit: usual };
  const spoken = typed.unit && UNIT_WORDS[typed.unit.toLowerCase()];
  // "Paneer 2" means two packets, not two grams.
  return { name, quantity, unit: spoken || ((usual === "G" || usual === "ML") && quantity < 20_000 ? "PACK" : usual) };
}

const BETWEEN = /[,;\n]/;

/** Everything in a line such as "milk, eggs 12, 2 kg onion". The same thing twice counts once, with the larger amount. */
export function parseNeeds(text: string): Need[] {
  const needs: Need[] = [];
  for (const part of text.split(BETWEEN)) {
    const need = parseNeed(part);
    const listed = need && needs.find((n) => sameFood(n.name, need.name));
    if (listed) Object.assign(listed, raise(listed, need));
    else if (need) needs.push(need);
  }
  return needs;
}

/** Whether a name can be added by itself. "Rice, basmati" would be read as two things and "7 Up" as seven of something. */
export function readsAsItself(name: string): boolean {
  const needs = parseNeeds(name);
  return needs.length === 1 && sameFood(needs[0].name, name);
}

/** Taps waiting to be saved together. Removing is saved first, so adding a thing again starts fresh. */
export type Taps = { add: string[]; drop: string[] };

/** The last tap on a thing decides. */
export function withTap(taps: Taps, kind: "add" | "drop", text: string): Taps {
  if (kind === "add") return { add: [...taps.add, ...text.split(BETWEEN)], drop: taps.drop };
  return {
    add: taps.add.filter((part) => !sameFood(parseNeed(part)?.name ?? "", text)),
    drop: taps.drop.includes(text) ? taps.drop : [...taps.drop, text],
  };
}

/** The next amount up or down for the − and + buttons, or null when it cannot go lower. */
export function nudge({ name, quantity, unit }: Need, up: boolean): number | null {
  const under = (limit: number) => (up ? quantity < limit : quantity <= limit);
  const step =
    unit === "KG" || unit === "L" ? (under(1000) ? 250 : under(5000) ? 500 : 1000)
    : unit === "G" || unit === "ML" ? (under(200_000) ? 50_000 : 100_000)
    : sameFood(name, "Eggs") && unit === "PCS" ? 6000
    : 1000;
  const next = up ? (Math.floor(quantity / step) + 1) * step : (Math.ceil(quantity / step) - 1) * step;
  return next > 0 ? next : null;
}

/** "1 kg", or just "12" for things that are counted. */
export const formatNeed = (quantity: number, unit: UnitCode) => (unit === "PCS" ? formatQty(quantity, unit).replace(/ pcs$/, "") : formatQty(quantity, unit));

/** The list as a message for whoever goes to the shop. */
export const shoppingMessage = (needs: Need[]) => ["To buy for the kitchen:", ...needs.map((n) => `• ${n.name}, ${formatNeed(n.quantity, n.unit)}`)].join("\n");

/** "Milk, Eggs, Onion and 3 more", for the title of an expense. */
export function namesInShort(names: string[], show = 4): string {
  const shown = names.length <= show + 1 ? names : names.slice(0, show);
  const rest = names.length - shown.length;
  const text = rest ? `${shown.join(", ")} and ${rest} more` : shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : (shown[0] ?? "");
  return text.length <= 120 ? text : `${text.slice(0, 119)}…`;
}

/** Main things to buy for dishes, by words in their names. Rice, flour and masala are left out, since most homes keep them. */
const INGREDIENTS: [RegExp, string[]][] = [
  [/chicken|murg/, ["Chicken", "Onion", "Tomato", "Ginger", "Garlic"]],
  [/mutton|keema/, ["Mutton", "Onion", "Tomato", "Ginger", "Garlic"]],
  [/\bfish\b/, ["Fish"]],
  [/prawn/, ["Prawns"]],
  [/\begg|omelet|bhurji|\banda/, ["Eggs", "Onion"]],
  [/paneer/, ["Paneer", "Onion", "Tomato"]],
  [/\baloo|potato|batata|pav bhaji/, ["Potato"]],
  [/\bgobi|cauliflower/, ["Cauliflower"]],
  [/cabbage|patta gobi/, ["Cabbage"]],
  [/bhindi|lady ?finger|okra/, ["Lady finger"]],
  [/palak|spinach/, ["Spinach"]],
  [/mat(a|t)r|peas/, ["Green peas"]],
  [/baingan|brinjal/, ["Brinjal"]],
  [/mix(ed)? veg|veg(etable)? (pulao|biryani|curry)|pav bhaji/, ["Carrot", "Beans", "Green peas", "Potato"]],
  [/salad/, ["Cucumber", "Tomato", "Onion", "Carrot", "Lemon"]],
  [/\bdal\b|sambh?ar|khichdi/, ["Toor dal", "Tomato"]],
  [/rajma/, ["Rajma", "Onion", "Tomato"]],
  [/chole|chana|chickpea/, ["Chickpeas", "Onion", "Tomato"]],
  [/poha/, ["Poha", "Onion"]],
  [/upma/, ["Rava", "Onion"]],
  [/curd|raita|dahi|kadhi/, ["Curd"]],
  [/bread|sandwich|toast/, ["Bread"]],
  [/idli|dosa/, ["Idli batter"]],
  [/besan|chilla|pakora/, ["Besan", "Onion"]],
  [/maggi|noodle/, ["Maggi"]],
  [/\btea\b|chai|coffee|\bmilk\b/, ["Milk"]],
  [/fruit/, ["Banana", "Apple"]],
];

export function ingredientsFor(dishes: string[]): string[] {
  const names = dishes.flatMap((dish) => INGREDIENTS.filter(([words]) => words.test(dish.toLowerCase())).flatMap(([, foods]) => foods));
  return [...new Set(names)];
}
