/**
 * The release this client was built from: client/package.json's version,
 * set at build time by Vite (`define` in vite.config.ts). `npm version` keeps
 * it equal in every package, so a new release updates it with no edits here.
 */
declare const __APP_VERSION__: string | undefined;

/** "dev" where the build did not set it (e.g. unit tests). */
export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
