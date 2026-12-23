/**
 * Production-build environment guard (Phase 07F).
 *
 * A production build (`vite build`, mode `production`) must fail clearly
 * when required Supabase configuration is missing, instead of silently
 * falling back to the local fixture preview. Local development
 * (`vite dev`, mode `development`) and tests (`vitest`, mode `test`)
 * keep working without configuration (fixture preview mode).
 *
 * Required variables (values are never printed):
 *  - VITE_SUPABASE_URL                 (https URL)
 *  - VITE_SUPABASE_PUBLISHABLE_KEY     (or legacy VITE_SUPABASE_ANON_KEY)
 *  - VITE_SYNTHETIC_EMAIL_DOMAIN
 */

export interface EnvLike {
  [key: string]: string | undefined;
}

export const REQUIRED_PRODUCTION_ENV = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY)',
  'VITE_SYNTHETIC_EMAIL_DOMAIN',
] as const;

export function assertProductionEnv(mode: string, env: EnvLike): void {
  if (mode !== 'production') return;

  const url = env.VITE_SUPABASE_URL?.trim() ?? '';
  const key =
    env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    env.VITE_SUPABASE_ANON_KEY?.trim() ||
    '';
  const domain = env.VITE_SYNTHETIC_EMAIL_DOMAIN?.trim() ?? '';

  const missing: string[] = [];
  if (!url) missing.push('VITE_SUPABASE_URL');
  if (!key) missing.push('VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY)');
  if (!domain) missing.push('VITE_SYNTHETIC_EMAIL_DOMAIN');

  if (missing.length > 0) {
    throw new Error(
      `[production-env-guard] Refusing to build for production: missing required ` +
      `environment variable(s): ${missing.join(', ')}. ` +
      `Set them in .env.local (see .env.example) or pass --mode development ` +
      `for a local preview build. No values were printed.`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('[production-env-guard] VITE_SUPABASE_URL is not a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('[production-env-guard] VITE_SUPABASE_URL must be an https URL.');
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    throw new Error('[production-env-guard] VITE_SYNTHETIC_EMAIL_DOMAIN must be a bare domain (e.g. cop.com).');
  }
  if (isServiceRoleStyleKey(key)) {
    throw new Error('[production-env-guard] Refusing a service-role style key in a browser build; use the publishable/anon key only.');
  }
}

/**
 * Detects service-role keys without printing the key: the new
 * `sb_secret_…` prefix, a literal marker, or a JWT whose payload role
 * claim is `service_role` (legacy JWT keys do not contain the literal
 * string, so the payload must be decoded to tell anon from service).
 */
function isServiceRoleStyleKey(key: string): boolean {
  if (key.includes('service_role') || key.startsWith('sb_secret')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as { role?: unknown };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}
