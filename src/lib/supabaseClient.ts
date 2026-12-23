/**
 * Supabase client configuration (Phase 07C).
 *
 * Browser code uses ONLY the project URL + publishable (anon) key from
 * VITE_ environment variables. The service-role/secret key must never
 * appear here, in the repo, or in the bundle. When the variables are unset
 * the app stays in the Phase 07A local-fixture/preview mode.
 *
 * The synthetic-email domain (decision A2) is environment configuration,
 * not hard-coded: usernames map internally to
 * `<username>@<VITE_SYNTHETIC_EMAIL_DOMAIN>` for Supabase Auth and the
 * synthetic address is never displayed in the UI.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const publishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ||
  '';

export function isSupabaseConfigured(): boolean {
  return url.length > 0 && publishableKey.length > 0;
}

export function getSyntheticEmailDomain(): string {
  return import.meta.env.VITE_SYNTHETIC_EMAIL_DOMAIN?.trim().toLowerCase() ?? '';
}

/** `<username>@<domain>` for internal Auth mapping only — never render this. */
export function syntheticEmail(username: string): string {
  return `${username.trim().toLowerCase()}@${getSyntheticEmailDomain()}`;
}

let cachedClient: SupabaseClient | null | undefined;

/** Lazily created singleton client, or null when unconfigured (fixture mode). */
export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient !== undefined) return cachedClient;
  cachedClient = isSupabaseConfigured() ? createClient(url, publishableKey) : null;
  return cachedClient;
}
