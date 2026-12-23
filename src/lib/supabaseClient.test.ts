import { afterEach, describe, expect, it, vi } from 'vitest';
import { bareUsername, getSyntheticEmailDomain, syntheticEmail } from './supabaseClient';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('bareUsername / syntheticEmail mapping', () => {
  it('maps a bare username to the synthetic address', () => {
    vi.stubEnv('VITE_SYNTHETIC_EMAIL_DOMAIN', 'cop.com');
    expect(bareUsername('ali')).toBe('ali');
    expect(syntheticEmail('ali')).toBe('ali@cop.com');
  });

  it('trims and lowercases the username', () => {
    vi.stubEnv('VITE_SYNTHETIC_EMAIL_DOMAIN', 'cop.com');
    expect(bareUsername('  Ali  ')).toBe('ali');
    expect(syntheticEmail('SAJJAD')).toBe('sajjad@cop.com');
  });

  it('strips a pasted full address instead of doubling the domain', () => {
    vi.stubEnv('VITE_SYNTHETIC_EMAIL_DOMAIN', 'cop.com');
    expect(bareUsername('ali@cop.com')).toBe('ali');
    expect(syntheticEmail('ali@cop.com')).toBe('ali@cop.com');
    expect(syntheticEmail('ALI@OTHER.example')).toBe('ali@cop.com');
  });

  it('normalizes the configured domain (trim + lowercase)', () => {
    vi.stubEnv('VITE_SYNTHETIC_EMAIL_DOMAIN', '  Cop.COM ');
    expect(getSyntheticEmailDomain()).toBe('cop.com');
    expect(syntheticEmail('helia')).toBe('helia@cop.com');
  });
});
