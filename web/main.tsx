import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { api } from './api.ts';
import type { Currency, Lang } from './i18n.ts';
import { Field, NeedLogin, useTitle } from './components/ui.tsx';
import { Account, Confirm, Forgot, Login, Reset, Signup } from './pages/account.tsx';
import { AdminLayout, AdminOrders, AdminProducts, AdminReports, EditProduct, Editor } from './pages/admin.tsx';
import { Help, Home } from './pages/home.tsx';
import { Lab } from './pages/lab.tsx';
import { CartPage, Checkout, OrderPage, Orders } from './pages/orders.tsx';
import { Playground } from './pages/playground.tsx';
import { Catalogue, ProductPage } from './pages/shop.tsx';
import { AppState, EnglishOnly, useApp, useText } from './state.tsx';
import './style.css';

function Header() {
  const { user, cartCount, isOn, signOut } = useApp();
  const { t } = useText();
  const navigate = useNavigate();
  const order = (n: number) => (isOn('focus_order') ? { tabIndex: 10 - n } : {});
  return (
    <header>
      <a className="skip" href="#main">{t('Skip to content')}</a>
      <div className="bar">
        <Link className="brand" to="/">Fernhill Hardware</Link>
        <nav aria-label={t('Main')}>
          <NavLink to="/shop" {...order(1)}>{t('Shop')}</NavLink>
          {user && <NavLink to="/orders" {...order(2)}>{t('Orders')}</NavLink>}
          {user?.role === 'admin' && <NavLink to="/admin" {...order(3)}>{t('Admin')}</NavLink>}
          <NavLink to="/help" {...order(4)}>{t('Help')}</NavLink>
        </nav>
        <nav aria-label={t('Account')}>
          <NavLink to="/cart" {...order(5)}>{t('Cart')} (<span data-testid="cart-count">{cartCount}</span>)</NavLink>
          {user ? <>
            <NavLink to="/account">{user.name}</NavLink>
            <button className="link" onClick={async () => { await api('/auth/logout', 'POST').catch(() => {}); signOut(); navigate('/'); }}>{t('Log out')}</button>
          </> : <><NavLink to="/login">{t('Log in')}</NavLink><NavLink to="/signup">{t('Sign up')}</NavLink></>}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  const { currency, setCurrency, setLang } = useApp();
  const { t, lang } = useText();
  return (
    <footer>
      <div className="bar">
        <nav aria-label={t('Footer')}><Link to="/shop">{t('Shop')}</Link><Link to="/help">{t('Help')}</Link><Link to="/orders">{t('Orders')}</Link></nav>
        <nav aria-label={t('For testers')}><Link to="/lab">Lab</Link><Link to="/playground">Playground</Link><a href="/docs">API docs</a><a href="http://localhost:8025">Inbox</a></nav>
        <div className="row">
          <Field label="Language" value={lang} onChange={(e) => setLang(e.target.value as Lang)} options={[['en', 'English'], ['de', 'Deutsch']]} />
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
  const { isOn, flags } = useApp();
  const active = flags.filter((f) => f.on).length;
  return (
    <>
      <Header />
      {active > 0 && <p className="lab-note" data-testid="lab-note">{active} {active === 1 ? 'defect is' : 'defects are'} turned on in the <Link to="/lab">Lab</Link>.</p>}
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
          <Route path="/account" element={<NeedLogin><Account /></NeedLogin>} />
          <Route path="/admin" element={<EnglishOnly><NeedLogin admin><AdminLayout /></NeedLogin></EnglishOnly>}>
            <Route index element={<Navigate to="products" replace />} />
            <Route path="products" element={<AdminProducts />} />
            <Route path="products/new" element={<Editor product={null} />} />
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

createRoot(document.getElementById('root')!).render(<BrowserRouter><AppState><App /></AppState></BrowserRouter>);
