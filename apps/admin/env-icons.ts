import type { Plugin } from "vite";

/** The icons of index.html and their staging copies (scripts/brand/generate.mjs writes both). */
export const STAGING_ICONS = {
  "/favicon.svg": "/favicon-staging.svg",
  "/apple-touch-icon.png": "/apple-touch-icon-staging.png",
} as const;

/**
 * Staging icons in index.html of a staging build, so a staging tab is not mistaken for production
 * (the same orange as the staging mobile build, assets/brand/README.md). The environment is the one
 * the image is built for: VITE_SENTRY_ENVIRONMENT of apps/admin/Dockerfile, `staging` or
 * `production`; unset (dev, e2e) keeps the production icons.
 */
export function envIcons(environment = process.env.VITE_SENTRY_ENVIRONMENT): Plugin {
  return {
    name: "sfa-env-icons",
    transformIndexHtml(html) {
      return environment === "staging" ? stagingIcons(html) : html;
    },
  };
}

export function stagingIcons(html: string): string {
  let result = html;
  for (const [icon, staging] of Object.entries(STAGING_ICONS)) {
    const href = `href="${icon}"`;
    // A renamed icon in index.html fails the build instead of shipping production icons to staging.
    if (!result.includes(href)) throw new Error(`index.html has no ${href}`);
    result = result.replace(href, `href="${staging}"`);
  }
  return result;
}
