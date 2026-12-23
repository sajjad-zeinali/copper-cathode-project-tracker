import { describe, expect, it } from 'vitest';
import { assertProductionEnv } from './envGuard';

const complete = {
  VITE_SUPABASE_URL: 'https://snwfpwekkvxpqquterqh.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
  VITE_SYNTHETIC_EMAIL_DOMAIN: 'cop.com',
};

describe('assertProductionEnv', () => {
  it('fails production builds when configuration is missing, naming variables only', () => {
    expect(() => assertProductionEnv('production', {})).toThrow(/missing required/);
    expect(() => assertProductionEnv('production', {})).toThrow(/VITE_SUPABASE_URL/);
    expect(() => assertProductionEnv('production', { VITE_SUPABASE_URL: 'https://x.supabase.co' }))
      .toThrow(/VITE_SUPABASE_PUBLISHABLE_KEY/);
    expect(() => assertProductionEnv('production', {
      VITE_SUPABASE_URL: 'https://x.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon-key',
    })).toThrow(/VITE_SYNTHETIC_EMAIL_DOMAIN/);
  });

  it('passes production builds with complete configuration (publishable or anon key)', () => {
    expect(() => assertProductionEnv('production', complete)).not.toThrow();
    const { VITE_SUPABASE_PUBLISHABLE_KEY: _omit, ...rest } = complete;
    expect(() => assertProductionEnv('production', { ...rest, VITE_SUPABASE_ANON_KEY: 'anon-key' })).not.toThrow();
  });

  it('rejects non-https URLs, malformed domains, and service-role style keys', () => {
    expect(() => assertProductionEnv('production', { ...complete, VITE_SUPABASE_URL: 'http://x.supabase.co' }))
      .toThrow(/https/);
    expect(() => assertProductionEnv('production', { ...complete, VITE_SYNTHETIC_EMAIL_DOMAIN: '@cop.com' }))
      .toThrow(/bare domain/);
    expect(() => assertProductionEnv('production', { ...complete, VITE_SUPABASE_PUBLISHABLE_KEY: 'service_role_secret' }))
      .toThrow(/service-role/);
    expect(() => assertProductionEnv('production', { ...complete, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_example' }))
      .toThrow(/service-role/);
  });

  it('rejects JWT keys whose payload role is service_role, allows anon JWTs', () => {
    const jwt = (role: string) => {
      const enc = (obj: unknown) =>
        btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ role })}.fakesignature`;
    };
    expect(() => assertProductionEnv('production', { ...complete, VITE_SUPABASE_PUBLISHABLE_KEY: jwt('service_role') }))
      .toThrow(/service-role/);
    expect(() => assertProductionEnv('production', { ...complete, VITE_SUPABASE_PUBLISHABLE_KEY: jwt('anon') }))
      .not.toThrow();
  });

  it('never blocks local development or tests (fixture preview stays usable)', () => {
    expect(() => assertProductionEnv('development', {})).not.toThrow();
    expect(() => assertProductionEnv('test', {})).not.toThrow();
  });
});
