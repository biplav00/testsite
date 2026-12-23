import { Link } from 'react-router';
import { api, type Page, type Product } from '../api.ts';
import { SearchBox } from '../components/search.tsx';
import { Loading, ProductGrid, useTitle } from '../components/ui.tsx';
import { variant } from '../experiments.ts';
import { useApp, useLoad, useText } from '../state.tsx';

export function Home() {
  useTitle('Home');
  const { currency } = useApp();
  const { t } = useText();
  const { data: categories } = useLoad(() => api<string[]>('/categories'), []);
  const { data, error, reload } = useLoad(() => api<Page<Product>>(`/products?pageSize=5&sort=newest&currency=${currency}`), [currency]);
  return (
    <>
      {variant('home_hero') === 'b'
        ? <div className="hero" data-testid="hero-b"><h1>{t('Everything for your workshop, delivered')}</h1><Link className="button primary" to="/shop">{t('Shop the range')}</Link></div>
        : <h1>{t('Tools and supplies for home and workshop')}</h1>}
      <SearchBox />
      <section aria-labelledby="categories">
        <h2 id="categories">{t('Categories')}</h2>
        <ul className="categories">{categories?.map((c) => <li key={c}><Link className="button" to={`/shop?category=${encodeURIComponent(c)}`}>{t(c)}</Link></li>)}</ul>
      </section>
      <section aria-labelledby="new">
        <h2 id="new">{t('New in')}</h2>
        {data ? <ProductGrid products={data.items} /> : <Loading error={error} retry={reload} />}
        <p><Link to="/shop">{t('See all products')}</Link></p>
      </section>
    </>
  );
}

const QUESTIONS = [
  ['How do I pay?', 'By card at checkout. Payment is fake, and the checkout page lists the card numbers to use.'],
  ['What does delivery cost?', 'It depends on where you live and what you spend. The cost is shown before you pay.'],
  ['Where is my order?', 'Open Orders and choose the order. Its page updates by itself when the status changes.'],
  ['Can I cancel an order?', 'An admin can cancel an order until it ships. The items go back into stock.'],
  ['I did not get an email.', 'Every email goes to the local inbox, linked at the bottom of each page.'],
];
export function Help() {
  useTitle('Help');
  const { t } = useText();
  return <><h1>{t('Help')}</h1>{QUESTIONS.map(([q, a]) => <details className="faq" key={q}><summary>{t(q)}</summary><p>{t(a)}</p></details>)}</>;
}
