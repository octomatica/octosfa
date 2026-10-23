import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type RouterHistory, RouterProvider } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useLanguage } from "./i18n/locale";
import type { Api } from "./lib/api";
import { ApiContext } from "./lib/api-context";
import { setReportingContext } from "./lib/error-reporting";
import { createAppRouter } from "./router";

/** The admin app on a restored (or empty) session. */
export function App({
  api,
  queryClient,
  history,
}: {
  api: Api;
  queryClient: QueryClient;
  history?: RouterHistory;
}) {
  // Another language re-mounts the screens: texts and formats outside components are read again.
  const { locale } = useLanguage();
  const [router] = useState(() => createAppRouter({ api, queryClient }, history));
  // Sign-in, sign-out or a refused refresh: re-run the guards; signed out — forget cached data.
  useEffect(
    () =>
      api.session.subscribe(() => {
        if (!api.session.get()) queryClient.clear();
        void router.invalidate();
      }),
    [api, queryClient, router],
  );
  // Tags of error reports: the user id, tenant and project of the screen (task 0.11).
  useEffect(() => {
    const update = () =>
      setReportingContext(api.session.get()?.user, router.state.matches.at(-1)?.params ?? {});
    update();
    const unsubscribeRouter = router.subscribe("onResolved", update);
    const unsubscribeSession = api.session.subscribe(update);
    return () => {
      unsubscribeRouter();
      unsubscribeSession();
    };
  }, [api, router]);
  return (
    <QueryClientProvider client={queryClient}>
      <ApiContext.Provider value={api}>
        <RouterProvider key={locale} router={router} />
      </ApiContext.Provider>
    </QueryClientProvider>
  );
}
