import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { forgetOffline, withPending } from './offline.ts';
import { translate, translateError, type Currency, type Lang } from './i18n.ts';
import { api, setCsrf, type Cart, type LabFlags, type User } from './api.ts';

type Me = { user: User; permissions: string[]; csrfToken: string };
type Lab = LabFlags & { page: string[] };
type State = {
  user: User | null; ready: boolean; cartCount: number; lab: Lab; can: (permission: string) => boolean;
  isOn: (key: string) => boolean;
  setLab: (lab: LabFlags) => Promise<void>;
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
export const EnglishOnly = ({ children }: { children: ReactNode }) => <LangContext value="en"><div lang="en" dir="ltr">{children}</div></LangContext>;
/** Arabic uses Arabic-Indic digits, as many Arabic sites do. */
export const LOCALES: Record<Lang, string> = { en: 'en-US', de: 'de-DE', ar: 'ar-EG' };

export function useText() {
  const lang = useContext(LangContext);
  const locale = LOCALES[lang];
  return {
    lang,
    // Numbers in text use the language's digits, as prices do. No thousands separators, so ids stay readable.
    t: (text: string, values: Record<string, string | number> = {}) => translate(lang, text,
      Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'number' ? new Intl.NumberFormat(locale, { useGrouping: false }).format(v) : v]))),
    errorText: (error: Error) => translateError(lang, error),
    money: (cents: number, currency: Currency) => new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100),
    time: (iso: string) => new Date(iso).toLocaleTimeString(lang === 'en' ? 'en-GB' : locale, { hour: '2-digit', minute: '2-digit' }),
    day: (iso: string) => new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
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
  const [lab, setLabState] = useState<Lab>({ flags: [], mysteryLeft: 0, page: [] });
  const [permissions, setPermissions] = useState<string[]>([]);
  const [cartCount, setCartCount] = useState(0);
  const german = navigator.language.startsWith('de');
  const browserLang: Lang = german ? 'de' : navigator.language.startsWith('ar') ? 'ar' : 'en';
  const [lang, setLang] = useStored<Lang>('lang', browserLang, ['en', 'de', 'ar']);
  const [currency, setCurrency] = useStored<Currency>('currency', german ? 'EUR' : 'USD', ['USD', 'EUR']);
  const [ready, setReady] = useState(false);

  const signIn = (me: Me) => { setCsrf(me.csrfToken); setUser(me.user); setPermissions(me.permissions); };
  const signOut = () => { setCsrf(null); setUser(null); setPermissions([]); setCartCount(0); void forgetOffline(); };
  const setLab = async (next: LabFlags) => {
    setLabState((old) => ({ ...old, ...next }));
    const page = await api<string[]>('/lab/page-flags').catch(() => []);
    setLabState((old) => ({ ...old, page }));
  };
  const refreshCart = useCallback(async () => {
    const cart = await api<Cart>(`/cart?currency=${currency}`).catch(() => null);
    if (cart) setCartCount(withPending(cart).items.reduce((n, i) => n + i.qty, 0));
  }, [currency]);

  useEffect(() => {
    Promise.all([
      api<Me>('/auth/me').then(signIn).catch(() => {}),
      api<LabFlags>('/lab/flags').then(setLab).catch(() => {}),
    ]).then(() => setReady(true));
  }, []);
  useEffect(() => { if (user) void refreshCart(); }, [user?.id, refreshCart]);

  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }, [lang]);

  const isOn = (key: string) => lab.page.includes(key);
  useEffect(() => {
    for (const key of ['poor_contrast', 'focus_order', 'layout_shift']) document.documentElement.classList.toggle(key, isOn(key));
  }, [lab]);

  return <Context value={{ user, ready, cartCount, lab, isOn, setLab, can: (p) => permissions.includes(p), signIn, signOut, setUser, refreshCart, currency, setCurrency, setLang }}><LangContext value={lang}>{children}</LangContext></Context>;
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
