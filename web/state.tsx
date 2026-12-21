import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { translate, translateError, type Currency, type Lang } from './i18n.ts';
import { api, setCsrf, type Cart, type Flag, type User } from './api.ts';

type Me = { user: User; csrfToken: string };
type State = {
  user: User | null; ready: boolean; cartCount: number; flags: Flag[];
  isOn: (key: string) => boolean;
  setFlags: (flags: Flag[]) => void;
  signIn: (me: Me) => void;
  signOut: () => void;
  setUser: (user: User) => void;
  refreshCart: () => Promise<void>;
  currency: Currency;
  setCurrency: (currency: Currency) => void;
  setLang: (lang: Lang) => void;
};
const Context = createContext<State>(null!);
export const useApp = () => useContext(Context);

const LangContext = createContext<Lang>('en');
/** Admin, Lab and Playground are English in every language. */
export const EnglishOnly = ({ children }: { children: ReactNode }) => <LangContext value="en"><div lang="en">{children}</div></LangContext>;

export function useText() {
  const lang = useContext(LangContext);
  const locale = lang === 'de' ? 'de-DE' : 'en-US';
  return {
    lang,
    t: (text: string, values?: Record<string, string | number>) => translate(lang, text, values),
    errorText: (error: Error) => translateError(lang, error),
    money: (cents: number, currency: Currency) => new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100),
    day: (iso: string) => new Date(iso).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
  };
}

/** Browser storage can be blocked; the choice then lasts until the page closes. */
function useStored<T extends string>(key: string, initial: T, allowed: T[]) {
  const [value, setValue] = useState<T>(() => {
    try { const saved = localStorage.getItem(key) as T; return allowed.includes(saved) ? saved : initial; } catch { return initial; }
  });
  const save = (next: T) => { setValue(next); try { localStorage.setItem(key, next); } catch { /* kept in memory */ } };
  return [value, save] as const;
}

export function AppState({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [cartCount, setCartCount] = useState(0);
  const german = navigator.language.startsWith('de');
  const [lang, setLang] = useStored<Lang>('lang', german ? 'de' : 'en', ['en', 'de']);
  const [currency, setCurrency] = useStored<Currency>('currency', german ? 'EUR' : 'USD', ['USD', 'EUR']);
  const [ready, setReady] = useState(false);

  const signIn = (me: Me) => { setCsrf(me.csrfToken); setUser(me.user); };
  const signOut = () => { setCsrf(null); setUser(null); setCartCount(0); };
  const refreshCart = useCallback(async () => {
    const cart = await api<Cart>('/cart').catch(() => null);
    if (cart) setCartCount(cart.items.reduce((n, i) => n + i.qty, 0));
  }, []);

  useEffect(() => {
    Promise.all([
      api<Me>('/auth/me').then(signIn).catch(() => {}),
      api<{ flags: Flag[] }>('/lab/flags').then((r) => setFlags(r.flags)).catch(() => {}),
    ]).then(() => setReady(true));
  }, []);
  useEffect(() => { if (user) void refreshCart(); }, [user?.id, refreshCart]);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const isOn = (key: string) => flags.some((f) => f.key === key && f.on);
  useEffect(() => {
    for (const key of ['poor_contrast', 'focus_order', 'layout_shift']) document.documentElement.classList.toggle(key, isOn(key));
  }, [flags]);

  return <Context value={{ user, ready, cartCount, flags, isOn, setFlags, signIn, signOut, setUser, refreshCart, currency, setCurrency, setLang }}><LangContext value={lang}>{children}</LangContext></Context>;
}

/** Loads data for a page. Ignores answers that arrive after the inputs changed. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    setError(null);
    load().then((d) => current && setData(d), (e) => current && setError(e));
    return () => { current = false; };
  }, [...deps, version]);
  return { data, error, setData, reload: () => setVersion((v) => v + 1) };
}
