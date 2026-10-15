import { QueryClient } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { createApi } from "./lib/api";
import { API_BASE_URL } from "./lib/config";
import "./index.css";

const api = createApi({ baseUrl: API_BASE_URL });
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

const root = document.getElementById("root");
if (!root) throw new Error("no #root element");

// The session is restored from the refresh cookie before the first route is chosen (S0-W2).
void api.restore().then(() => {
  createRoot(root).render(
    <StrictMode>
      <App api={api} queryClient={queryClient} />
    </StrictMode>,
  );
});
