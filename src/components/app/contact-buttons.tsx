import { MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hasWhatsApp, isPhone, telHref, whatsAppHref } from "@/lib/phone";

/** Call and WhatsApp. Shows nothing when what was typed is not a phone number. */
export function ContactButtons({ name, phone }: { name: string; phone: string | null | undefined }) {
  if (!isPhone(phone)) return null;
  return (
    <span className="flex shrink-0 gap-1 print:hidden">
      <Button asChild variant="outline" size="icon"><a href={telHref(phone)} aria-label={`Call ${name}`}><Phone className="text-ink-blue" /></a></Button>
      {hasWhatsApp(phone) && <Button asChild variant="outline" size="icon"><a href={whatsAppHref(phone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${name}`}><MessageCircle className="text-ink-green" /></a></Button>}
    </span>
  );
}
