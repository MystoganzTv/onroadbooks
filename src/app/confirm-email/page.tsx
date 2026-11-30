import { EmailConfirmation } from "@/components/auth/email-confirmation";
import { getAppLocale } from "@/lib/i18n-server";
export const dynamic = "force-dynamic";
export const metadata = { title: "Confirm email · OnRoad Books", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export default async function Page() {
  return <EmailConfirmation locale={await getAppLocale()} />;
}
