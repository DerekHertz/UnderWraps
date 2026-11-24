/**
 * The /dev pages are a design-review gallery, not product. They exist in development, and in a
 * production build only when GIFT_DEV_UI=1 was set at build time (the e2e suite does this).
 * Anywhere else they 404.
 */
export function isDevUiEnabled(env: { NODE_ENV?: string; GIFT_DEV_UI?: string }): boolean {
  return env.NODE_ENV !== "production" || env.GIFT_DEV_UI === "1";
}
