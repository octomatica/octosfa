import logoUrl from "@/assets/octosfa-logo.svg";
import { useT } from "@/i18n";

/** Product icon (generated from assets/brand) with the app's name: header and sign-in page. */
export function Brand() {
  const t = useT();
  return (
    <span className="flex items-center gap-2">
      <img src={logoUrl} alt="" width={28} height={28} />
      <span>{t.brand}</span>
    </span>
  );
}
