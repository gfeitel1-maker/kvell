/**
 * Whether this build is the public trial site (D202, CLOUD-580 to CLOUD-582). Always false here; the
 * trial's build (cloudflare/trial/rollup.config.mjs) puts cloudflare/trial/on.ts in this file's place, so
 * the preview's tools for builders are left out of what it builds, not only hidden.
 */
export const TRIAL = false;
export const COMBINED = false;
