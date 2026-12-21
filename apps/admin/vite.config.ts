import { fileURLToPath } from "node:url";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { envIcons } from "./env-icons.ts";
import { helpFrontmatter } from "./help-frontmatter.ts";

// Source maps of the production build go to Sentry, so stack traces of admin errors are readable
// (task 0.11). Only with SENTRY_AUTH_TOKEN (a secret of the image build, never in the bundle);
// the maps are "hidden" (no sourceMappingURL) and the Dockerfile deletes them before nginx.
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;

/** With the token, where to upload is required: a build that cannot upload fails instead. */
function sentryUpload(authToken: string) {
  const required = (name: string) => {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is required with SENTRY_AUTH_TOKEN`);
    return value;
  };
  return {
    authToken,
    org: required("SENTRY_ORG"),
    project: required("SENTRY_PROJECT"),
    release: { name: required("VITE_SENTRY_RELEASE") },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    helpFrontmatter(),
    envIcons(),
    sentryVitePlugin({
      disable: !sentryAuthToken,
      telemetry: false,
      ...(sentryAuthToken ? sentryUpload(sentryAuthToken) : {}),
    }),
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { sourcemap: "hidden" },
  // Port of ADMIN_ORIGIN in .env.example: the API allows CORS only from this origin.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
