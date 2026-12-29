const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const under100 = (n: number) => (n < 20 ? ONES[n] : [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join("-"));

function words(n: number): string {
  const parts: string[] = [];
  for (const [size, name] of [[1e7, "crore"], [1e5, "lakh"], [1e3, "thousand"], [100, "hundred"]] as const) {
    const count = Math.floor(n / size);
    if (count) parts.push(`${count > 99 ? words(count) : under100(count)} ${name}`);
    n %= size;
  }
  if (n) parts.push(under100(n));
  return parts.join(" ");
}

/** 3200050 paise is "Rupees thirty-two thousand and fifty paise only", the way receipts write it. */
export function rupeesInWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `Rupees ${rupees ? words(rupees) : "zero"}${rest ? ` and ${under100(rest)} paise` : ""} only`;
}
