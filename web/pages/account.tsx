import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api, type ApiError, type User } from '../api.ts';
import { Field, Form, useTitle } from '../components/ui.tsx';
import { useApp, useText } from '../state.tsx';

const Email = () => <Field label="Email" name="email" type="email" autoComplete="email" required />;
const NewPassword = ({ label = 'Password' }) => <Field label={label} name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />;

const OAUTH_ERRORS: Record<string, string> = {
  oauth_state: 'The sign-in did not start in this browser. Try again.',
  oauth_cancelled: 'Sign-in was cancelled.',
  oauth_failed: 'The sign-in service gave no valid answer. Try again.',
  oauth_unverified: 'Your email address is not verified there, so we can\'t use it.',
  oauth_two_factor: 'This account uses two-factor login. Log in with your password.',
};
const Code = () => <Field label="Two-factor code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" title="6 digits" required hint="Six digits from your authenticator app." />;

export function Login() {
  useTitle('Log in');
  const { signIn, isOn } = useApp();
  const { t } = useText();
  const [needsCode, setNeedsCode] = useState(false);
  const navigate = useNavigate();
  const next = useSearchParams()[0].get('next') ?? '/';
  const oauthError = OAUTH_ERRORS[useSearchParams()[0].get('error') ?? ''];
  // Only paths on this site, so a link can't send people elsewhere after login.
  const target = /^\/(?![/\\])/.test(next) ? next : '/';
  return (
    <>
      <h1>{t('Log in')}</h1>
      {oauthError && <p role="alert" className="error">{t(oauthError)}</p>}
      <Form action="Log in" submit={async (v) => {
        try {
          signIn(await api('/auth/login', 'POST', v));
        } catch (e) {
          if ((e as ApiError).code === 'two_factor_required') setNeedsCode(true);
          throw e;
        }
        if (isOn('open_redirect')) location.assign(next);
        else navigate(target);
      }}>
        <Email />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        {needsCode && <Code />}
      </Form>
      <p><a className="button" href="/api/auth/oauth/start">{t('Continue with Pretend ID')}</a></p>
      <p><Link to="/forgot">{t('Forgot your password?')}</Link></p>
      <p>{t('New here?')} <Link to="/signup">{t('Sign up')}</Link></p>
    </>
  );
}

export function Signup() {
  useTitle('Sign up');
  const { t } = useText();
  const [email, setEmail] = useState('');
  if (email) return <><h1>{t('Check your email')}</h1><p>{t('We sent a confirmation link to {email}.', { email })} <a href="http://localhost:8025">{t('Open the local inbox')}</a></p></>;
  return (
    <>
      <h1>{t('Sign up')}</h1>
      <Form action="Create account" submit={async (v) => { await api('/auth/signup', 'POST', v); setEmail(v.email); }}>
        <Field label="Name" name="name" autoComplete="name" required maxLength={100} />
        <Email />
        <NewPassword />
      </Form>
    </>
  );
}

export function Confirm() {
  useTitle('Confirm email');
  const { t, errorText } = useText();
  const token = useSearchParams()[0].get('token') ?? '';
  const [result, setResult] = useState<Error | 'ok' | null>(null);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    api('/auth/confirm', 'POST', { token }).then(() => setResult('ok'), setResult);
  }, [token]);
  if (!result) return <p role="status">{t('Confirming…')}</p>;
  return result === 'ok' ? <><h1>{t('Email confirmed')}</h1><p>{t('You can log in now.')}</p><Link className="button primary" to="/login">{t('Log in')}</Link></>
    : <><h1>{t('Email not confirmed')}</h1><p role="alert" className="error">{errorText(result)}</p></>;
}

export function Forgot() {
  useTitle('Reset your password');
  const { t } = useText();
  const [sent, setSent] = useState(false);
  if (sent) return <><h1>{t('Check your email')}</h1><p>{t('If that address has an account, we sent it a link.')} <a href="http://localhost:8025">{t('Open the local inbox')}</a></p></>;
  return <><h1>{t('Reset your password')}</h1><Form action="Email me a link" submit={async (v) => { await api('/auth/forgot', 'POST', v); setSent(true); }}><Email /></Form></>;
}

export function Reset() {
  useTitle('Choose a new password');
  const { t } = useText();
  const token = useSearchParams()[0].get('token') ?? '';
  const [done, setDone] = useState(false);
  const { signOut } = useApp();
  if (done) return <><h1>{t('Password changed')}</h1><Link className="button primary" to="/login">{t('Log in')}</Link></>;
  return (
    <><h1>{t('Choose a new password')}</h1>
      <Form action="Save password" submit={async (v) => { await api('/auth/reset', 'POST', { token, password: v.password }); signOut(); setDone(true); }}><NewPassword label="New password" /></Form></>
  );
}

export function Account() {
  useTitle('Account');
  const { t } = useText();
  const { user, setUser } = useApp();
  const [saved, setSaved] = useState(false);
  return (
    <>
      <h1>{t('Account')}</h1>
      <p>{user!.email}, <span data-testid="role">{user!.role}</span></p>
      <Form action="Save" submit={async (v) => { setSaved(false); setUser(await api<User>('/auth/me', 'PATCH', v)); setSaved(true); }}>
        <Field label="Name" name="name" defaultValue={user!.name} required maxLength={100} />
      </Form>
      {saved && <p role="status">{t('Saved.')}</p>}
      <TwoFactor />
    </>
  );
}

function TwoFactor() {
  const { user, setUser } = useApp();
  const { t } = useText();
  const [secret, setSecret] = useState('');
  const save = (path: string) => async (v: Record<string, string>) => { setUser(await api<User>(path, 'POST', v)); setSecret(''); };
  return (
    <section aria-labelledby="two-factor">
      <h2 id="two-factor">{t('Two-factor login')}</h2>
      {user!.twoFactor ? <>
        <p>{t('On. You need a code each time you log in.')}</p>
        <Form key="off" action="Turn off" submit={save('/auth/2fa/disable')}><Code /></Form>
      </> : secret ? <>
        <p>{t('Add this key to your authenticator app, then enter the code it shows:')} <code data-testid="totp-secret">{secret}</code></p>
        <Form key="on" action="Turn on" submit={save('/auth/2fa/enable')}><Code /></Form>
      </> : <>
        <p>{t('Off. Turn it on to ask for a code from an authenticator app at login.')}</p>
        <Form key="setup" action="Set up" submit={async () => setSecret((await api<{ secret: string }>('/auth/2fa/setup', 'POST')).secret)} />
      </>}
    </section>
  );
}
