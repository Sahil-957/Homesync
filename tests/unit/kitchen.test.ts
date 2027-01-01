import { describe, expect, it } from "vitest";
import { COMMON_DISHES } from "@/lib/dishes";
import { FOOD_GROUPS, formatNeed, ingredientsFor, knownFood, namesInShort, nudge, parseNeed, parseNeeds, raise, readsAsItself, sameFood, shoppingMessage, withTap, type Taps } from "@/lib/kitchen";

const foods = FOOD_GROUPS.flatMap((g) => g.foods);

describe("typed shopping", () => {
  it.each([
    ["milk", "Milk", 1000, "L"],
    ["Eggs 30", "Eggs", 30_000, "PCS"],
    ["onion 2 kg", "Onion", 2000, "KG"],
    ["2kg onions", "Onion", 2000, "KG"],
    ["1.5 litre milk", "Milk", 1500, "L"],
    ["half kg paneer", "Paneer", 500, "KG"],
    ["chicken half kg", "Chicken", 500, "KG"],
    ["paneer 2", "Paneer", 2000, "PACK"],
    ["tomatoes", "Tomato", 1000, "KG"],
    ["potatoes 3", "Potato", 3000, "KG"],
    ["bhindi 250 g", "Lady finger", 250_000, "G"],
    ["eggs 2 dozen", "Eggs", 2000, "DOZEN"],
    ["2 red candles", "Red candles", 2000, "PCS"],
    ["  birthday   cake ", "Birthday cake", 1000, "PCS"],
    ["7up", "7up", 1000, "PCS"],
    ["5 star chocolate", "Star chocolate", 5000, "PCS"],
  ])("reads “%s”", (text, name, quantity, unit) => {
    expect(parseNeed(text)).toEqual({ name, quantity, unit });
  });

  it("splits a line, drops blanks and repeats", () => {
    expect(parseNeeds("milk, eggs 12,, 2 kg onion, Egg").map((n) => n.name)).toEqual(["Milk", "Eggs", "Onion"]);
    expect(parseNeeds(" , ")).toEqual([]);
  });

  it("stays fast on awkward input", () => {
    const started = performance.now();
    parseNeeds(`${"1 ".repeat(199)}x`);
    parseNeeds("a ".repeat(200));
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe("amounts", () => {
  it("steps by what people buy, and stops before zero", () => {
    const step = (name: string, quantity: number, unit: Parameters<typeof formatNeed>[1], up: boolean) => nudge({ name, quantity, unit }, up);
    expect([step("Onion", 1000, "KG", true), step("Onion", 1000, "KG", false), step("Rice", 5000, "KG", true), step("Onion", 250, "KG", false)]).toEqual([1500, 750, 6000, null]);
    expect([step("Eggs", 12_000, "PCS", true), step("Eggs", 6000, "PCS", false), step("Lemon", 4000, "PCS", false), step("Ginger", 100_000, "G", false)]).toEqual([18_000, null, 3000, 50_000]);
    // Every amount can be stepped down to nothing without getting stuck.
    for (const f of foods) {
      let quantity: number | null = f.quantity;
      for (let i = 0; quantity !== null && i < 50; i += 1) quantity = nudge({ ...f, quantity }, false);
      expect(quantity, f.name).toBeNull();
    }
  });

  it("writes a message that is easy to read at a shop", () => {
    expect(shoppingMessage(parseNeeds("milk, eggs, bhindi"))).toBe("To buy for the kitchen:\n• Milk, 1 L\n• Eggs, 12\n• Lady finger, 0.5 kg");
  });

  it("shortens long titles", () => {
    expect(namesInShort(["Milk"])).toBe("Milk");
    expect(namesInShort(["Milk", "Eggs"])).toBe("Milk and Eggs");
    expect(namesInShort(["A", "B", "C", "D", "E", "F"])).toBe("A, B, C, D and 2 more");
    expect(namesInShort(Array(5).fill("x".repeat(80))).length).toBe(120);
  });
});

describe("the built-in list", () => {
  it("has no word that means two things", () => {
    const words = foods.flatMap((f) => [f.name, ...f.also].map((word) => ({ word, name: f.name })));
    for (const { word, name } of words) expect(knownFood(word)?.name, word).toBe(name);
    for (const f of foods) expect(parseNeed(f.name), f.name).toEqual({ name: f.name, quantity: f.quantity, unit: f.unit });
  });

  it("suggests only things it knows, for the usual dishes", () => {
    for (const dish of Object.values(COMMON_DISHES).flat()) for (const name of ingredientsFor([dish])) expect(foods.some((f) => f.name === name), `${dish}: ${name}`).toBe(true);
    expect(ingredientsFor(["Chicken curry", "Chapati", "Tea"])).toEqual(["Chicken", "Onion", "Tomato", "Ginger", "Garlic", "Milk"]);
    expect(ingredientsFor(["Egg curry"])).toEqual(["Eggs", "Onion"]);
    expect(ingredientsFor(["Veggie delight"])).toEqual([]);
    expect(sameFood("Tomatoes", "tomato ")).toBe(true);
    expect(sameFood("Wheat flour", "atta")).toBe(true);
    expect(sameFood("Rice", "Rajma")).toBe(false);
  });

  it("keeps the larger amount, or the newly typed measure", () => {
    expect(raise({ quantity: 1000, unit: "KG" }, { quantity: 500_000, unit: "G" })).toEqual({ quantity: 1000, unit: "KG" });
    expect(raise({ quantity: 1000, unit: "KG" }, { quantity: 1500_000, unit: "G" })).toEqual({ quantity: 1500, unit: "KG" });
    expect(raise({ quantity: 200_000, unit: "G" }, { quantity: 2000, unit: "PACK" })).toEqual({ quantity: 2000, unit: "PACK" });
  });

  it("keeps the larger amount when one line names a thing twice", () => {
    expect(parseNeeds("onion 3 kg, onion").map((n) => [n.name, n.quantity])).toEqual([["Onion", 3000]]);
    expect(parseNeeds("onion, onion 3 kg").map((n) => [n.name, n.quantity])).toEqual([["Onion", 3000]]);
  });

  it("only suggests names that can be added as they are", () => {
    expect(["Curry leaves", "Onions", "Rice, basmati", "7 Up", ""].filter(readsAsItself)).toEqual(["Curry leaves", "Onions"]);
  });
});

describe("quick taps saved together", () => {
  const after = (...taps: ["add" | "drop", string][]) => taps.reduce<Taps>((all, [kind, text]) => withTap(all, kind, text), { add: [], drop: [] });
  const added = (taps: Taps) => parseNeeds(taps.add.join(",")).map((n) => [n.name, n.quantity]);

  it("lets the last tap on a thing decide", () => {
    const off = after(["add", "milk; eggs, onion 2 kg"], ["drop", "Eggs"], ["drop", "Onion"]);
    expect(added(off)).toEqual([["Milk", 1000]]);
    expect(off.drop).toEqual(["Eggs", "Onion"]);
    expect(added(after(["add", "onion 3 kg"], ["drop", "Onion"], ["add", "Onion"]))).toEqual([["Onion", 1000]]);
  });

  it("keeps the larger amount and whole names", () => {
    expect(added(after(["add", "onion 3 kg"], ["add", "Onion"]))).toEqual([["Onion", 3000]]);
    const rice = after(["add", "Rice"], ["drop", "Rice, basmati"], ["drop", "Rice, basmati"]);
    expect(added(rice).map(([name]) => name)).toEqual(["Rice"]);
    expect(rice.drop).toEqual(["Rice, basmati"]);
  });
});
