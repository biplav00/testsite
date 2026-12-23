import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, type Page, type Product, type Review } from '../api.ts';
import { Field, Form, Breadcrumbs, Loading, Pager, ProductGrid, ProductImage, Rating, useTitle } from '../components/ui.tsx';
import { variant } from '../experiments.ts';
import { offlineOn, queueChange } from '../offline.ts';
import { toast } from '../toast.tsx';
import { useApp, useLoad, useText } from '../state.tsx';

const SORTS: [string, string][] = [['featured', 'Featured'], ['name', 'Name'], ['price_asc', 'Price, low to high'], ['price_desc', 'Price, high to low'], ['newest', 'Newest']];

export function Catalogue() {
  useTitle('Shop');
  const { currency } = useApp();
  const { t } = useText();
  const [search, setSearch] = useSearchParams();
  const { data, error, reload } = useLoad(() => api<Page<Product>>(`/products?${search}${search.size ? '&' : ''}currency=${currency}`), [search.toString(), currency]);
  const { data: categories } = useLoad(() => api<string[]>('/categories'), []);

  // Any filter change goes back to page 1.
  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(search);
    if (!('page' in changes)) next.delete('page');
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
    setSearch(next);
  }

  return (
    <>
      <h1>{t('Shop')}</h1>
      <form className="filters" role="search" onSubmit={(e) => { e.preventDefault(); update({ q: String(new FormData(e.currentTarget).get('q')) }); }}>
        <Field key={search.get('q')} label="Search products" name="q" type="search" defaultValue={search.get('q') ?? ''} />
        <button className="primary">{t('Search')}</button>
        <Field label="Category" value={search.get('category') ?? ''} onChange={(e) => update({ category: e.target.value })} options={[['', 'All categories'], ...(categories ?? [])]} />
        <Field label="Sort by" value={search.get('sort') ?? 'featured'} onChange={(e) => update({ sort: e.target.value })} options={SORTS} />
        <label className="check"><input type="checkbox" checked={search.get('inStock') === 'true'} onChange={(e) => update({ inStock: e.target.checked ? 'true' : '' })} /> {t('In stock only')}</label>
      </form>
      {error || !data ? <Loading error={error} retry={reload} /> : <>
        <p role="status" data-testid="result-count">{t(data.total === 1 ? '{n} product' : '{n} products', { n: data.total })}</p>
        {data.total === 0 && <p>{t('Nothing matches these filters. Try a shorter search or another category.')}</p>}
        <h2 className="hidden">{t('Results')}</h2>
        <ProductGrid products={data.items} />
        <Pager {...data} go={(page) => { update({ page: String(page) }); scrollTo(0, 0); }} />
      </>}
    </>
  );
}

export function ProductPage() {
  const { id } = useParams();
  const { user, isOn, refreshCart, currency } = useApp();
  const { t, money, day } = useText();
  const navigate = useNavigate();
  const [added, setAdded] = useState(false);
  const [page, setPage] = useState(1);
  const { data: product, error, reload } = useLoad(() => api<Product>(`/products/${id}?currency=${currency}`), [id, currency]);
  const reviews = useLoad(() => api<Page<Review>>(`/products/${id}/reviews?page=${page}`), [id, page]);
  useTitle(product?.name ?? 'Product');
  if (error || !product) return <Loading error={error} retry={reload} />;

  return (
    <>
      <Breadcrumbs trail={[['Shop', '/shop'], [product.category, `/shop?category=${encodeURIComponent(product.category)}`]]} here={product.name} />
      <div className="product">
        <ProductImage id={product.id} name={product.name} />
        <div>
          <h1>{product.name}</h1>
          <p className="price">{money(product.priceCents, product.currency)}</p>
          <Rating value={product.rating} count={product.reviewCount} />
          <p>{product.description}</p>
          <p data-testid="stock">{product.stock === 0 ? t('Out of stock') : t('{n} in stock', { n: product.stock })}</p>
          {product.stock > 0 && <div className={`add-${variant('add_button')}`}><Form action="Add to cart" submit={async (v) => {
            setAdded(false);
            if (!user) return navigate(`/login?next=/products/${id}`);
            const qty = Number(v.qty);
            await api(`/cart/items/${id}`, 'PUT', { qty }).catch((e) => {
              if (e.code !== 'network' || !offlineOn()) throw e;
              queueChange({ productId: product.id, name: product.name, priceCents: product.priceCents, qty });
            });
            await refreshCart();
            setAdded(true);
            toast(t('Added {name} to your cart.', { name: product.name }));
          }}>
            <Field label="Quantity" name="qty" type="number" min={1} max={Math.min(99, product.stock)} defaultValue={1} required />
          </Form></div>}
          {added && <p role="status">{t('In your cart.')} <Link to="/cart">{t('View cart')}</Link></p>}
          <small>SKU {product.sku}</small>
        </div>
      </div>
      <section aria-labelledby="reviews">
        <h2 id="reviews">{t('Reviews')}</h2>
        {user ? <Form action="Post review" submit={async (v, form) => {
          await api(`/products/${id}/reviews`, 'POST', { rating: Number(v.rating), body: v.body });
          form.reset();
          setPage(1);
          reviews.reload();
          toast(t('Thank you for your review.'));
          reload();
        }}>
          <Field label="Rating" name="rating" options={['5', '4', '3', '2', '1']} />
          <Field label="Your review" name="body" multiline required maxLength={2000} />
        </Form> : <p><Link to={`/login?next=/products/${id}`}>{t('Log in to write a review.')}</Link></p>}
        {!reviews.data ? <Loading error={reviews.error} retry={reviews.reload} /> : <>
          <ul className="reviews">
            {reviews.data.items.map((r) => (
              <li key={r.id} data-testid="review">
                <strong>{r.author}</strong> <Rating value={r.rating} /> <time dateTime={r.createdAt}>{day(r.createdAt)}</time>
                {isOn('stored_xss') ? <p dangerouslySetInnerHTML={{ __html: r.body }} /> : <p>{r.body}</p>}
              </li>
            ))}
          </ul>
          <Pager {...reviews.data} go={setPage} />
        </>}
      </section>
    </>
  );
}
