/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    user: import('./types').User | null;
    /** Server runtime environment variables (Vercel / Node.js process.env) */
    runtimeEnv: Record<string, string | undefined> | undefined;
  }
}
