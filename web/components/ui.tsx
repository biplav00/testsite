import { useEffect, useId, useState, type CSSProperties, type FormEvent, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Product } from '../api.ts';
import { LOCALES, useApp, useText } from '../state.tsx';

export function useTitle(title: string) {
  const text = useText().t(title);
  useEffect(() => { document.title = `${text} | Fernhill Hardware`; }, [text]);
}

type FieldProps = { label: string; hint?: string; options?: (string | [value: string, label: string])[]; multiline?: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { onChange?: (e: { target: { value: string } }) => void };
export function Field({ label, hint, options, multiline, ...input }: FieldProps) {
  const { isOn } = useApp();
  const { t } = useText();
  const id = useId();
  const props: any = { ...input, id, 'aria-describedby': hint ? `${id}-hint` : undefined };
  if (isOn('focus_order')) props.tabIndex = 50 - label.length;
  return (
    <div className="field">
      {isOn('missing_labels') ? <span className="label">{t(label)}</span> : <label htmlFor={id}>{t(label)}</label>}
      {options ? <select {...props}>{options.map((o) => (typeof o === 'string' ? [o, o] as const : o)).map(([value, text]) => <option key={value} value={value}>{t(text)}</option>)}</select>
        : multiline ? <textarea rows={4} {...props} /> : <input {...props} />}
      {hint && <small id={`${id}-hint`}>{t(hint)}</small>}
    </div>
  );
}

/** A form that shows its own error and blocks a second submit while the first is running. */
export function Form({ submit, action, children, allowRepeat, className, danger }: { submit: (values: Record<string, string>, form: HTMLFormElement) => Promise<unknown>; action: string; children?: ReactNode; allowRepeat?: boolean; className?: string; danger?: boolean }) {
  const { t, errorText } = useText();
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy && !allowRepeat) return;
    const form = e.currentTarget;
    setBusy(true);
    setError(null);
    try {
      await submit(Object.fromEntries(new FormData(form)) as Record<string, string>, form);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={className} onSubmit={onSubmit} aria-busy={busy}>
      {children}
      {error && <p role="alert" className="error">{errorText(error)}</p>}
      <button className={danger ? 'primary danger' : 'primary'} disabled={busy && !allowRepeat}>{t(action)}</button>
    </form>
  );
}

export function Loading({ error, retry }: { error: Error | null; retry?: () => void }) {
  const { t, errorText } = useText();
  // Grey placeholder lines while waiting. The hidden text is what screen readers and tests can find.
  if (!error) return <div className="skeleton" role="status" aria-busy="true"><span className="visually-hidden">{t('Loading…')}</span><i /><i /><i /></div>;
  return <div><p role="alert" className="error">{errorText(error)}</p>{retry && <button onClick={retry}>{t('Try again')}</button>}</div>;
}

export function ProductImage({ id, name, version = 0 }: { id: number; name: string; version?: number }) {
  const { isOn } = useApp();
  const alt = isOn('missing_labels') ? {} : { alt: name };
  return <img className="product-image" src={`/api/products/${id}/image?v=${version}`} {...alt} {...(isOn('layout_shift') ? {} : { width: 240, height: 240 })} />;
}

export function Pager({ page, pageSize, total, go }: { page: number; pageSize: number; total: number; go: (page: number) => void }) {
  const { t } = useText();
  const last = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav aria-label={t('Pages')} className="pager">
      <button disabled={page <= 1} onClick={() => go(page - 1)}>{t('Previous')}</button>
      <span data-testid="page-status">{t('Page {page} of {last}', { page, last })}</span>
      <button disabled={page >= last} onClick={() => go(page + 1)}>{t('Next')}</button>
    </nav>
  );
}

export function Breadcrumbs({ trail, here }: { trail: [string, string][]; here: string }) {
  const { t } = useText();
  return (
    <nav aria-label={t('Breadcrumb')} className="crumbs"><ol>
      {trail.map(([name, to]) => <li key={to}><Link to={to}>{t(name)}</Link></li>)}
      <li aria-current="page">{t(here)}</li>
    </ol></nav>
  );
}

export function ProductGrid({ products }: { products: Product[] }) {
  const { t, money } = useText();
  return (
    <ul className="grid">
      {products.map((p) => (
        <li key={p.id} data-testid="product-card">
          <Link to={`/products/${p.id}`}><ProductImage id={p.id} name="" /><h3>{p.name}</h3></Link>
          <p className="price">{money(p.priceCents, p.currency)}</p>
          <Rating value={p.rating} count={p.reviewCount} />
          {p.stock === 0 && <p className="muted">{t('Out of stock')}</p>}
        </li>
      ))}
    </ul>
  );
}

export function Rating({ value, count }: { value: number; count?: number }) {
  const { t, lang } = useText();
  return <span className={count === 0 ? 'rating' : 'rating stars'} style={{ '--rating': value } as CSSProperties}>{count === 0 ? t('No reviews yet') : t('{value} out of 5', { value: value.toLocaleString(LOCALES[lang]) })}{count ? ` (${count.toLocaleString(LOCALES[lang])})` : ''}</span>;
}

/** An order or return status as a coloured label. */
export function Status({ status, ...rest }: { status: string } & HTMLAttributes<HTMLElement>) {
  const { t } = useText();
  return <strong className="badge" data-status={status} {...rest}>{t(status === 'payment_failed' ? 'payment failed' : status)}</strong>;
}

export function NeedLogin({ admin, children }: { admin?: boolean; children: ReactNode }) {
  const { user, ready } = useApp();
  const { t } = useText();
  if (!ready) return <Loading error={null} />;
  if (!user) return <><h1>{t('Log in first')}</h1><p>{t('You need an account to see this page.')}</p><Link className="button primary" to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}>{t('Log in')}</Link></>;
  if (admin && user.role === 'customer') return <><h1>Staff only</h1><p>Your account can't open this page.</p></>;
  return children;
}
