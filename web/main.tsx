import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { api } from './api.ts';
import { assignVariants } from './experiments.ts';
import { offlineOn, pendingChanges, setOffline, syncChanges } from './offline.ts';
import { Toasts } from './toast.tsx';
import type { Currency, Lang } from './i18n.ts';
import { Field, NeedLogin, useTitle } from './components/ui.tsx';
import { Account, Confirm, Forgot, Login, Reset, Signup } from './pages/account.tsx';
import { AdminHome, AdminLayout, AdminOrders, AdminProducts, AdminReports, EditProduct, Editor } from './pages/admin.tsx';
import { Help, Home } from './pages/home.tsx';
import { Lab } from './pages/lab.tsx';
import { CartPage, Checkout, OrderPage, Orders } from './pages/orders.tsx';
import { Support } from './pages/support.tsx';
import { AdminChat, AdminChats, AdminImport, AdminReturns, AdminUsers } from './pages/staff.tsx';
import { Playground } from './pages/playground.tsx';
import { Catalogue, ProductPage } from './pages/shop.tsx';
import { AppState, EnglishOnly, useApp, useText } from './state.tsx';
import './style.css';

function Header() {
  const { user, cartCount, isOn, signOut } = useApp();
  const { t } = useText();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const order = (n: number) => (isOn('focus_order') ? { tabIndex: 10 - n } : {});
  return (
    <header>
      <a className="skip" href="#main">{t('Skip to content')}</a>
      <div className={open ? 'bar open' : 'bar'}>
        <Link className="brand" to="/">Fernhill Hardware</Link>
        <button className="link menu-toggle" aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen(!open)}>{t('Menu')}</button>
        <nav id="main-nav" className="main-nav" aria-label={t('Main')}>
          <NavLink to="/shop" {...order(1)}>{t('Shop')}</NavLink>
          {user && <NavLink to="/orders" {...order(2)}>{t('Orders')}</NavLink>}
          {user && user.role !== 'customer' && <NavLink to="/admin" {...order(3)}>{t('Admin')}</NavLink>}
          <NavLink to="/help" {...order(4)}>{t('Help')}</NavLink>
          {user && <NavLink to="/support" {...order(5)}>{t('Support')}</NavLink>}
        </nav>
        <nav className="account-nav" aria-label={t('Account')}>
          <NavLink className="cart-link" to="/cart" {...order(5)}>{t('Cart')} (<span data-testid="cart-count">{cartCount}</span>)</NavLink>
          {user ? <>
            <NavLink to="/account">{user.name}</NavLink>
            <button className="link" onClick={async () => { await api('/auth/logout', 'POST').catch(() => {}); signOut(); navigate('/'); }}>{t('Log out')}</button>
          </> : <><NavLink to="/login">{t('Log in')}</NavLink><NavLink to="/signup">{t('Sign up')}</NavLink></>}
        </nav>
      </div>
    </header>
  );
}

/** Sends cart changes made offline as soon as the connection is back. */
function OfflineSync() {
  const { user, refreshCart } = useApp();
  const { t, errorText } = useText();
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!user || !offlineOn()) return;
    const sync = async () => {
      if (!pendingChanges().length) return;
      const { sent, refused } = await syncChanges((c) => (c.qty === null ? api(`/cart/items/${c.productId}`, 'DELETE') : api(`/cart/items/${c.productId}`, 'PUT', { qty: c.qty })));
      if (sent || refused.length) setMessage([sent ? t('Your offline cart changes are saved.') : '', ...refused.map((r) => `${r.name}: ${errorText(r.error)}`)].filter(Boolean).join(' '));
      void refreshCart();
      dispatchEvent(new Event('cart-synced'));
    };
    void sync();
    addEventListener('online', sync);
    return () => removeEventListener('online', sync);
  }, [user?.id]);
  return message ? <p className="lab-note" role="status" data-testid="offline-sync">{message}</p> : null;
}

function OfflineSwitch() {
  const { t } = useText();
  const [on, setOn] = useState(offlineOn);
  if (!('serviceWorker' in navigator)) return null;
  return <label className="check"><input type="checkbox" checked={on} onChange={async (e) => {
    const next = e.target.checked;
    setOn(next);
    await setOffline(next).catch(() => setOn(!next));
  }} /> {t('Work offline')}</label>;
}

function Footer() {
  const { currency, setCurrency, setLang } = useApp();
  const { t, lang } = useText();
  return (
    <footer>
      <div className="bar">
        <nav aria-label={t('Footer')}><Link to="/shop">{t('Shop')}</Link><Link to="/help">{t('Help')}</Link><Link to="/orders">{t('Orders')}</Link></nav>
        <nav aria-label={t('For testers')}><Link to="/lab">Lab</Link><Link to="/playground">Playground</Link><a href="/docs">API docs</a><a href="http://localhost:8025">Inbox</a><a href="http://localhost:9090/charges">Payments</a></nav>
        <div className="row">
          <OfflineSwitch />
          <Field label="Language" value={lang} onChange={(e) => setLang(e.target.value as Lang)} options={[['en', 'English'], ['de', 'Deutsch'], ['ar', 'العربية']]} />
          <Field label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} options={['USD', 'EUR']} />
        </div>
      </div>
    </footer>
  );
}

function ShiftBanner() {
  const { pathname } = useLocation();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(false);
    const timer = setTimeout(() => setShown(true), 1200);
    return () => clearTimeout(timer);
  }, [pathname]);
  return shown ? <aside className="banner" data-testid="shift-banner">Free delivery on every order this week.</aside> : null;
}

function NotFound() {
  useTitle('Page not found');
  const { t } = useText();
  return <><h1>{t('Page not found')}</h1><p>{t('There is nothing at this address.')}</p><Link to="/shop">{t('Go to the shop')}</Link></>;
}

function App() {
  const { isOn, lab: { flags, mysteryLeft } } = useApp();
  const active = flags.filter((f) => f.on).length;
  return (
    <>
      <Header />
      {active > 0 && <p className="lab-note" data-testid="lab-note">{active} {active === 1 ? 'defect is' : 'defects are'} turned on in the <Link to="/lab">Lab</Link>.</p>}
      {mysteryLeft > 0 && <p className="lab-note" data-testid="mystery-note">{mysteryLeft} hidden {mysteryLeft === 1 ? 'defect is' : 'defects are'} active. <Link to="/lab">Lab</Link></p>}
      <OfflineSync />
      <Toasts />
      {isOn('layout_shift') && <ShiftBanner />}
      <main id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Catalogue />} />
          <Route path="/help" element={<Help />} />
          <Route path="/products/:id" element={<ProductPage />} />
          <Route path="/cart" element={<NeedLogin><CartPage /></NeedLogin>} />
          <Route path="/checkout" element={<Navigate to="/checkout/address" replace />} />
          <Route path="/checkout/:step" element={<NeedLogin><Checkout /></NeedLogin>} />
          <Route path="/orders" element={<NeedLogin><Orders /></NeedLogin>} />
          <Route path="/orders/:id" element={<NeedLogin><OrderPage /></NeedLogin>} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/confirm" element={<Confirm />} />
          <Route path="/forgot" element={<Forgot />} />
          <Route path="/reset" element={<Reset />} />
          <Route path="/support" element={<NeedLogin><Support /></NeedLogin>} />
          <Route path="/account" element={<NeedLogin><Account /></NeedLogin>} />
          <Route path="/admin" element={<EnglishOnly><NeedLogin admin><AdminLayout /></NeedLogin></EnglishOnly>}>
            <Route index element={<AdminHome />} />
            <Route path="products" element={<AdminProducts />} />
            <Route path="products/new" element={<Editor product={null} />} />
            <Route path="products/import" element={<AdminImport />} />
            <Route path="returns" element={<AdminReturns />} />
            <Route path="chats" element={<AdminChats />} />
            <Route path="chats/:id" element={<AdminChat />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="products/:id" element={<EditProduct />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="reports" element={<AdminReports />} />
          </Route>
          <Route path="/lab" element={<EnglishOnly><Lab /></EnglishOnly>} />
          <Route path="/playground" element={<EnglishOnly><Playground /></EnglishOnly>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
    </>
  );
}

assignVariants();
createRoot(document.getElementById('root')!).render(<BrowserRouter><AppState><App /></AppState></BrowserRouter>);
