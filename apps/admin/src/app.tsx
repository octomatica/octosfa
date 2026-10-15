import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type RouterHistory, RouterProvider } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { Api } from "./lib/api";
import { ApiContext } from "./lib/api-context";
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
  return (
    <QueryClientProvider client={queryClient}>
      <ApiContext.Provider value={api}>
        <RouterProvider router={router} />
      </ApiContext.Provider>
    </QueryClientProvider>
  );
}
