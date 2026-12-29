/** Phone numbers are kept as typed. These build links that a phone or computer can open. */
const digitsOf = (phone: string) => phone.replace(/\D/g, "");

/** Short numbers count too, such as 1912 for a power cut. */
export const isPhone = (value: string | null | undefined): value is string => Boolean(value) && /^[+\d][\d\s()-]*$/.test(value!.trim()) && digitsOf(value!).length >= 3 && digitsOf(value!).length <= 15;

/** Helplines and short office numbers can be called but not messaged. */
export const hasWhatsApp = (value: string | null | undefined): value is string => isPhone(value) && digitsOf(value).length >= 10;

export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** Opens a WhatsApp chat with the message typed in, ready to send. Without a number, WhatsApp asks who to send it to. */
export function whatsAppHref(phone: string | null | undefined, text?: string): string {
  const digits = hasWhatsApp(phone) ? digitsOf(phone).replace(/^0+/, "") : "";
  // Ten digits means an Indian mobile number typed without the country code.
  const number = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
