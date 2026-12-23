import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ThemeToggle } from '../components/AppShell';
import { useSession } from '../context/SessionContext';
import { bareUsername, getSyntheticEmailDomain } from '../lib/supabaseClient';
import type { Member } from '../types/task';

/**
 * Login page (Phase 07C).
 *
 * Configured mode: real username/password sign-in. The entered username is
 * mapped internally to a synthetic email (`<username>@<domain>` from env)
 * for Supabase Auth; that address is never displayed. Four pre-created
 * accounts only — no public signup, no password-reset UI (owner resets via
 * the Supabase Dashboard). Errors are generic.
 *
 * Unconfigured mode (Phase 07A local build): validation-only form plus the
 * explicitly labelled local preview. Nothing is sent or stored.
 */
export function LoginPage({ members, membersReady }: { members: Member[]; membersReady: boolean }) {
  const navigate = useNavigate();
  const { backendConfigured, signIn, enterPreview } = useSession();
  const syntheticDomain = getSyntheticEmailDomain();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewMemberId, setPreviewMemberId] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: string[] = [];
    if (!username.trim()) {
      next.push('Username is required.');
    } else if (!/^[A-Za-z0-9_.-]+$/.test(bareUsername(username))) {
      // A pasted full address ("ali@cop.com") is tolerated — bareUsername
      // strips the domain — but spaces or other characters are not a username.
      next.push('Enter your username only — no email address, no spaces.');
    }
    if (!password) next.push('Password is required.');
    if (!backendConfigured && password && password.length < 10) {
      next.push('Password must be at least 10 characters.');
    }
    setErrors(next);
    setSubmitted(true);
    if (next.length > 0) return;

    if (!backendConfigured) {
      // Local-only surface: deliberately no sign-in attempt and no storage.
      return;
    }
    setBusy(true);
    try {
      await signIn(username, password);
      setPassword('');
      navigate('/');
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Invalid username or password.']);
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = () => {
    enterPreview(previewMemberId || null);
    navigate('/');
  };

  return (
    <div className="login-page">
      <header className="login-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">Cu</div>
          <div>
            <p className="brand-title">Copper Project</p>
            <p className="brand-subtitle">Feasibility task tracker</p>
          </div>
        </div>
        <ThemeToggle />
      </header>

      <main className="login-main">
        <section className="login-card" aria-labelledby="login-heading">
          <h1 id="login-heading">Sign in</h1>
          <p className="muted">
            {backendConfigured
              ? <>Enter your <strong>username only</strong> — not your email address.
                  {syntheticDomain && <> The <code>@{syntheticDomain}</code> part is added automatically.</>} Then enter your password.</>
              : 'Sign-in is not connected in this local foundation build. The form below shows the approved sign-in surface and its validation only — nothing you type is sent or stored.'}
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label htmlFor="username">Username</label>
              <input
                id="username"
                name="username"
                autoComplete="username"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-describedby="username-hint"
                placeholder="Username only, e.g. ali"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <p className="field-hint" id="username-hint">
                Username only — do not enter an email address.
                {syntheticDomain && <> <code>@{syntheticDomain}</code> is added automatically.</>}
              </p>
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                aria-describedby="password-hint"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <p className="field-hint" id="password-hint">Minimum 10 characters (approved policy).</p>
            </div>

            {errors.length > 0 && (
              <div className="form-errors" role="alert">
                <ul>
                  {errors.map((e) => <li key={e}>{e}</li>)}
                </ul>
              </div>
            )}
            {submitted && !backendConfigured && errors.length === 0 && (
              <p className="form-notice" role="status">
                Authentication is not connected yet, so this did not sign you in.
                Use the local preview below to inspect the shell.
              </p>
            )}

            <button type="submit" className="button button-primary login-submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Log in'}
            </button>
            <p className="muted small">
              Four pre-created accounts only — there is no public signup. Forgotten
              passwords are reset by Sajjad through the Supabase Dashboard.
            </p>
          </form>
        </section>

        {!backendConfigured && (
          <section className="login-card preview-card" aria-labelledby="preview-heading">
            <h2 id="preview-heading">Local preview</h2>
            <p className="muted">
              Previewing is <strong>not</strong> signing in. It opens the local shell
              (fixture data, mutations disabled) so pages can be inspected. Optionally
              choose a member to scope the My Tasks and Reviews summaries.
            </p>
            <div className="field">
              <label htmlFor="preview-member">Preview as (optional)</label>
              <select
                id="preview-member"
                value={previewMemberId}
                onChange={(e) => setPreviewMemberId(e.target.value)}
                disabled={!membersReady}
              >
                <option value="">No member selected</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.displayName}</option>
                ))}
              </select>
            </div>
            <button type="button" className="button button-secondary" onClick={handlePreview} disabled={!membersReady}>
              Preview shell locally
            </button>
            {!membersReady && <p className="muted small">Loading member list…</p>}
          </section>
        )}
      </main>
    </div>
  );
}
