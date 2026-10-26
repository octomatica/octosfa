import { Link } from "@tanstack/react-router";
import {
  type ComponentType,
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import logoUrl from "@/assets/octosfa-logo.svg";
import {
  BuilderIcon,
  ChatsIcon,
  HelpIcon,
  OfflineIcon,
  PhoneIcon,
  PhotosIcon,
  PlanIcon,
  ProductListsIcon,
  RecognitionIcon,
  ReportsIcon,
  ServerIcon,
  TasksIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { OctopusBackdrop } from "@/features/octopus/octopus-backdrop";
import { type Messages, useT } from "@/i18n";
import { type Locale, setLanguagePreference, useLanguage } from "@/i18n/locale";
import { homePath, PATHS } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { cn } from "@/lib/utils";
import "./showcase-page.css";

type Feature = keyof Messages["showcase"]["features"];

/** Cards of «Features» in their order; shelf recognition is RFC-6, not built yet: «Coming soon». */
const FEATURES: readonly { key: Feature; icon: ComponentType<{ className?: string }> }[] = [
  { key: "offline", icon: OfflineIcon },
  { key: "builder", icon: BuilderIcon },
  { key: "photos", icon: PhotosIcon },
  { key: "tasks", icon: TasksIcon },
  { key: "assortment", icon: ProductListsIcon },
  { key: "plan", icon: PlanIcon },
  { key: "reports", icon: ReportsIcon },
  { key: "chats", icon: ChatsIcon },
  { key: "help", icon: HelpIcon },
];
const STEPS = ["project", "visit", "field", "report"] as const;
const ROLES = ["field", "supervisor", "admin", "client"] as const;
const LOCALES: readonly Locale[] = ["en", "ru"];

/** Delay step of a block in a row of blocks rising into view (`showcase-page.css`). */
const order = (i: number) => ({ "--i": i }) as CSSProperties;

/**
 * Marks the section `data-shown` once it comes into view, which starts the rise of its blocks.
 * Without IntersectionObserver (old browsers, tests) the section is shown at once.
 */
function Reveal({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const section = ref.current;
    if (shown || !section) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setShown(true);
      },
      { threshold: 0.15 },
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, [shown]);
  return (
    <section ref={ref} id={id} data-shown={shown || undefined} className={className}>
      {children}
    </section>
  );
}

/**
 * What OctoSFA can do (issue 398, ADR-0125): the start page of a guest at `/` and, for the signed
 * in, `/features` from the user menu. Texts from the catalog, no request to the API.
 */
export function ShowcasePage() {
  const api = useApi();
  const all = useT();
  const t = all.showcase;
  const locale = useLanguage().locale;
  const user = useSyncExternalStore(
    (listener) => api.session.subscribe(listener),
    () => api.session.get()?.user,
  );
  const enter = user ? homePath(user) : PATHS.login;
  const enterLabel = user ? t.openAdmin : t.signIn;

  useEffect(() => {
    const before = document.title;
    document.title = t.pageTitle;
    return () => {
      document.title = before;
    };
  }, [t.pageTitle]);

  const RecognitionCard = (
    <div
      className="showcase-reveal grid gap-3 rounded-2xl border border-dashed border-primary/60 bg-accent/40 p-6 sm:col-span-full md:grid-cols-[auto_1fr] md:items-center md:gap-6"
      style={order(FEATURES.length % 3)}
    >
      <RecognitionIcon className="size-8 text-link" />
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-xl">{t.features.recognition.title}</h3>
          <span className="rounded-full bg-primary px-2 py-0.5 font-medium text-primary-foreground text-xs">
            {t.soon}
          </span>
        </div>
        <p className="text-muted-foreground leading-relaxed">{t.features.recognition.text}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-svh overflow-x-hidden bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5">
        <span className="flex items-center gap-2 font-bold text-xl">
          <img src={logoUrl} alt="" width={32} height={32} />
          {t.product}
        </span>
        <nav
          aria-label={t.sections}
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm"
        >
          <a href="#features" className="text-muted-foreground hover:text-foreground">
            {t.navFeatures}
          </a>
          <a href="#how" className="text-muted-foreground hover:text-foreground">
            {t.navHow}
          </a>
          <a href="#roles" className="text-muted-foreground hover:text-foreground">
            {t.navRoles}
          </a>
          <fieldset className="flex gap-1 rounded-md bg-muted p-1">
            <legend className="sr-only">{t.language}</legend>
            {LOCALES.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={locale === l}
                onClick={() => setLanguagePreference(l)}
                className={cn(
                  "rounded px-2 py-0.5 text-xs uppercase",
                  locale === l
                    ? "bg-background font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {l}
                <span className="sr-only"> {all.userMenu.languages[l]}</span>
              </button>
            ))}
          </fieldset>
          <Button asChild size="sm">
            <Link to={enter as "/"}>{enterLabel}</Link>
          </Button>
        </nav>
      </header>

      <main>
        <Reveal className="mx-auto flex max-w-6xl flex-wrap items-center gap-12 px-6 pt-12 pb-14 md:pt-20">
          <div className="grid min-w-0 flex-[1_1_480px] gap-6">
            <p
              className="showcase-reveal flex w-fit items-center gap-2 rounded-full border px-3 py-1 text-muted-foreground text-sm"
              style={order(0)}
            >
              <span className="showcase-pulse size-2 rounded-full bg-success" />
              {t.badge}
            </p>
            <h1
              className="showcase-reveal showcase-h1 font-extrabold tracking-tight"
              style={order(1)}
            >
              {t.title}
              <br />
              <span className="text-link">{t.titleAccent}</span>
              <span className="showcase-caret text-link" aria-hidden="true">
                _
              </span>
            </h1>
            <p
              className="showcase-reveal max-w-xl text-xl text-muted-foreground leading-relaxed"
              style={order(2)}
            >
              {t.lead}
            </p>
            <div className="showcase-reveal flex flex-wrap gap-3" style={order(3)}>
              <Button asChild className="h-11 px-6 text-base">
                <Link to={enter as "/"}>{enterLabel}</Link>
              </Button>
              <Button asChild variant="outline" className="h-11 px-6 text-base">
                <a href="#features">{t.seeFeatures}</a>
              </Button>
            </div>
          </div>
          <div
            className="showcase-reveal relative aspect-square w-full min-w-0 max-w-md flex-[1_1_320px] overflow-hidden rounded-3xl border bg-card"
            style={order(4)}
          >
            <OctopusBackdrop />
          </div>
        </Reveal>

        <div aria-hidden="true" className="overflow-hidden whitespace-nowrap border-y py-4">
          <div className="showcase-ticker inline-flex gap-12 pl-12 text-muted-foreground">
            {[...t.ticker, ...t.ticker].map((item, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the list repeats itself for the loop
              <span key={i} className="flex items-center gap-12">
                {item}
                <span className="text-link">●</span>
              </span>
            ))}
          </div>
        </div>

        <Reveal id="features" className="mx-auto grid max-w-6xl gap-10 px-6 pt-20 pb-10">
          <div className="grid max-w-2xl gap-3">
            <p className="font-semibold text-link text-sm uppercase tracking-widest">
              {t.featuresKicker}
            </p>
            <h2 className="showcase-h2 font-bold tracking-tight">{t.featuresTitle}</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ key, icon: Icon }, i) => (
              <div
                key={key}
                className="showcase-reveal grid content-start gap-3 rounded-2xl border bg-card p-6 transition-[border-color,translate] hover:-translate-y-1 hover:border-primary motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                style={order(i % 3)}
              >
                <Icon className="size-7 text-link" />
                <h3 className="font-semibold text-xl">{t.features[key].title}</h3>
                <p className="text-muted-foreground leading-relaxed">{t.features[key].text}</p>
              </div>
            ))}
            {RecognitionCard}
          </div>
        </Reveal>

        <Reveal className="mx-auto max-w-6xl px-6 py-10">
          <div className="flex flex-wrap items-center gap-10 rounded-3xl border bg-card p-8 md:p-10">
            <div className="showcase-reveal grid min-w-0 flex-[1_1_340px] gap-3" style={order(0)}>
              <p className="font-semibold text-sm text-success uppercase tracking-widest">
                {t.syncKicker}
              </p>
              <h2 className="font-bold text-2xl tracking-tight">{t.syncTitle}</h2>
              <p className="text-xl text-muted-foreground leading-relaxed">{t.syncText}</p>
            </div>
            <div
              className="showcase-reveal flex min-w-0 flex-[1_1_340px] items-center gap-3"
              style={order(1)}
            >
              <SyncEnd icon={PhoneIcon} label={t.phone} active />
              <div aria-hidden="true" className="relative h-0.5 min-w-24 flex-1 bg-border">
                {["bg-chart-1", "bg-chart-2", "bg-chart-3"].map((color, i) => (
                  <span
                    key={color}
                    className={cn("showcase-packet absolute -top-1.5 size-3.5 rounded", color)}
                    style={order(i)}
                  />
                ))}
              </div>
              <SyncEnd icon={ServerIcon} label={t.server} />
            </div>
          </div>
        </Reveal>

        <Reveal id="how" className="mx-auto grid max-w-6xl gap-9 px-6 pt-16 pb-10">
          <div className="grid gap-3">
            <p className="font-semibold text-link text-sm uppercase tracking-widest">
              {t.howKicker}
            </p>
            <h2 className="showcase-h2 font-bold tracking-tight">{t.howTitle}</h2>
          </div>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, i) => (
              <li
                key={step}
                className="showcase-reveal grid content-start gap-2 border-primary border-t-2 pt-5"
                style={order(i)}
              >
                <span
                  aria-hidden="true"
                  className="showcase-h2 font-extrabold text-muted-foreground/40"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="font-semibold text-xl">{t.steps[step].title}</h3>
                <p className="text-muted-foreground leading-relaxed">{t.steps[step].text}</p>
              </li>
            ))}
          </ol>
        </Reveal>

        <Reveal id="roles" className="mx-auto grid max-w-6xl gap-8 px-6 py-16">
          <h2 className="showcase-h2 font-bold tracking-tight">{t.rolesTitle}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROLES.map((role, i) => (
              <div
                key={role}
                className="showcase-reveal grid content-start gap-2 rounded-2xl border p-6"
                style={order(i)}
              >
                <h3 className="font-semibold text-xl">{t.roles[role].title}</h3>
                <p className="text-muted-foreground leading-relaxed">{t.roles[role].text}</p>
              </div>
            ))}
          </div>
        </Reveal>

        <Reveal className="mx-auto max-w-6xl px-6 pt-6 pb-24">
          <div className="showcase-reveal flex flex-wrap items-center justify-between gap-6 rounded-3xl bg-primary p-10 text-primary-foreground md:p-14">
            <div className="grid min-w-0 flex-[1_1_380px] gap-2">
              <h2 className="showcase-h2 font-bold tracking-tight">
                {user ? t.ctaTitleSignedIn : t.ctaTitle}
              </h2>
              <p className="text-xl opacity-90">{user ? t.ctaTextSignedIn : t.ctaText}</p>
            </div>
            <Button asChild variant="outline" className="h-12 px-7 text-base text-foreground">
              <Link to={enter as "/"}>{enterLabel}</Link>
            </Button>
          </div>
        </Reveal>
      </main>

      <footer className="border-t p-6 text-center text-muted-foreground text-sm">{t.footer}</footer>
    </div>
  );
}

function SyncEnd({
  icon: Icon,
  label,
  active,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  active?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid h-36 w-24 shrink-0 place-content-center justify-items-center gap-2 rounded-2xl border-2 text-muted-foreground text-sm",
        active ? "border-primary" : "border-border",
      )}
    >
      <Icon className="size-6 text-foreground" />
      {label}
    </div>
  );
}
