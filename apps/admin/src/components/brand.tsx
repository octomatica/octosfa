import logoUrl from "@/assets/octosfa-logo.svg";

/** Product icon (generated from assets/brand) with the app's name: header and sign-in page. */
export function Brand() {
  return (
    <span className="flex items-center gap-2">
      <img src={logoUrl} alt="" width={28} height={28} />
      <span>OctoSFA Admin</span>
    </span>
  );
}
