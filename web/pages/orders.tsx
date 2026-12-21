import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { api, type Cart, type FullOrder, type Order, type Page } from '../api.ts';
import { Breadcrumbs, Field, Form, Loading, Pager, useTitle } from '../components/ui.tsx';
import { useApp, useLoad, useText } from '../state.tsx';

type Priced = Pick<Cart, 'currency' | 'subtotalCents' | 'discountCents' | 'deliveryCents' | 'totalCents'>;
function Totals({ cart, delivery = true }: { cart: Priced; delivery?: boolean }) {
  const { t, money } = useText();
  // The cart page can't know the region yet, so it leaves delivery out.
  const total = delivery ? cart.totalCents : cart.totalCents - cart.deliveryCents;
  return (
    <dl className="totals">
      <dt>{t('Subtotal')}</dt><dd data-testid="subtotal">{money(cart.subtotalCents, cart.currency)}</dd>
      {cart.discountCents > 0 && <><dt>{t('Discount')}</dt><dd data-testid="discount">-{money(cart.discountCents, cart.currency)}</dd></>}
      {delivery && <><dt>{t('Delivery')}</dt><dd data-testid="delivery">{cart.deliveryCents ? money(cart.deliveryCents, cart.currency) : t('Free')}</dd></>}
      <dt>{t('Total')}</dt><dd data-testid="total"><strong>{money(total, cart.currency)}</strong></dd>
    </dl>
  );
}

export function CartPage() {
  useTitle('Cart');
  const { refreshCart, currency } = useApp();
  const { t, money, errorText } = useText();
  const { data: cart, error, reload } = useLoad(() => api<Cart>(`/cart?currency=${currency}`), [currency]);
  const [problem, setProblem] = useState<Error | null>(null);
  if (error || !cart) return <><h1>{t('Cart')}</h1><Loading error={error} retry={reload} /></>;
  if (!cart.items.length) return <><h1>{t('Cart')}</h1><p>{t('Your cart is empty.')}</p><Link to="/shop">{t('Go to the shop')}</Link></>;

  async function change(id: number, qty: number | null) {
    setProblem(null);
    try {
      await (qty === null ? api(`/cart/items/${id}`, 'DELETE') : api(`/cart/items/${id}`, 'PUT', { qty }));
    } catch (e) { setProblem(e as Error); }
    reload();
    void refreshCart();
  }
  return (
    <>
      <h1>{t('Cart')}</h1>
      {problem && <p role="alert" className="error">{errorText(problem)}</p>}
      <div className="scroll"><table>
        <thead><tr>{['Product', 'Price', 'Quantity', 'Total', 'Remove'].map((h) => <th scope="col" key={h}>{t(h)}</th>)}</tr></thead>
        <tbody>{cart.items.map((i) => (
          <tr key={i.productId}>
            <td><Link to={`/products/${i.productId}`}>{i.name}</Link></td>
            <td className="num">{money(i.priceCents, cart.currency)}</td>
            <td><select aria-label={t('Quantity of {name}', { name: i.name })} value={i.qty} onChange={(e) => change(i.productId, Number(e.target.value))}>
              {[...new Set([...Array.from({ length: Math.min(10, i.stock) }, (_, n) => n + 1), i.qty])].map((n) => <option key={n}>{n}</option>)}
            </select></td>
            <td className="num">{money(i.priceCents * i.qty, cart.currency)}</td>
            <td><button aria-label={t('Remove {name}', { name: i.name })} onClick={() => change(i.productId, null)}>{t('Remove')}</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      <Totals cart={cart} delivery={false} />
      <Link className="button primary" to="/checkout">{t('Check out')}</Link>
    </>
  );
}

const STEPS = ['Address', 'Payment', 'Review'];
const REGIONS: [string, string][] = [['mainland', 'Mainland'], ['islands', 'Islands'], ['international', 'International']];
/** One page per step, at /checkout/address, /checkout/payment and /checkout/review. */
export function Checkout() {
  const { user, isOn, refreshCart, currency } = useApp();
  const { t, money } = useText();
  const navigate = useNavigate();
  const slug = useParams().step;
  const step = STEPS.findIndex((s) => s.toLowerCase() === slug);
  const setStep = (n: number) => navigate(`/checkout/${STEPS[n].toLowerCase()}`);
  const [address, setAddress] = useState<Record<string, string>>({ name: user!.name, region: 'mainland' });
  const [payment, setPayment] = useState<Record<string, string>>({});
  const [discountCode, setDiscountCode] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const priced = (code: string) => `/cart?currency=${currency}&region=${address.region}${code && `&discountCode=${encodeURIComponent(code)}`}`;
  const { data: cart, error, setData, reload } = useLoad(() => api<Cart>(priced(discountCode)), [currency, address.region]);
  const heading = useRef<HTMLHeadingElement>(null);
  useTitle(STEPS[step] ?? 'Checkout');
  useEffect(() => { if (step > 0) heading.current?.focus(); }, [step]);
  // Card details stay in memory only, so a reload or a direct link starts again at the first unfinished step.
  const furthest = !address.line1 ? 0 : !payment.cardNumber ? 1 : 2;
  if (step < 0 || step > furthest) return <Navigate to={`/checkout/${STEPS[Math.min(furthest, step < 0 ? 0 : step)].toLowerCase()}`} replace />;
  if (error || !cart) return <><h1>{t('Checkout')}</h1><Loading error={error} retry={reload} /></>;
  if (!cart.items.length) return <><h1>{t('Checkout')}</h1><p>{t('Your cart is empty.')}</p><Link to="/shop">{t('Go to the shop')}</Link></>;

  return (
    <>
      <Breadcrumbs trail={[['Cart', '/cart']]} here="Checkout" />
      <h1>{t('Checkout')}</h1>
      <ol className="steps">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined}>{t(s)}</li>)}</ol>
      <h2 ref={heading} tabIndex={-1}>{t(STEPS[step])}</h2>
      {step === 0 && <Form key="address" action="Continue to payment" submit={async (v) => { setAddress(v); setStep(1); }}>
        <Field label="Full name" name="name" autoComplete="name" defaultValue={address.name} required maxLength={100} />
        <Field label="Address" name="line1" autoComplete="address-line1" defaultValue={address.line1} required maxLength={200} />
        <Field label="City" name="city" autoComplete="address-level2" defaultValue={address.city} required maxLength={100} />
        <Field label="Postcode" name="postcode" autoComplete="postal-code" defaultValue={address.postcode} required minLength={3} maxLength={12} />
        <Field label="Deliver to" name="region" defaultValue={address.region} options={REGIONS} />
      </Form>}
      {step === 1 && <Form key="payment" action="Continue to review" submit={async (v) => { setPayment({ ...v, cardNumber: v.cardNumber.replaceAll(' ', '') }); setStep(2); }}>
        <p>{t('Payment is fake. Use 4242 4242 4242 4242 to pay, or 4000 0000 0000 0002 to be declined.')}</p>
        <Field label="Card number" name="cardNumber" inputMode="numeric" defaultValue={payment.cardNumber} required pattern="(\d ?){16}" title="16 digits" />
        <Field label="Expiry" name="expiry" placeholder="MM/YY" defaultValue={payment.expiry} required pattern="(0[1-9]|1[0-2])/\d{2}" title="MM/YY" />
        <Field label="Security code" name="cvc" inputMode="numeric" defaultValue={payment.cvc} required pattern="\d{3}" title="3 digits" />
      </Form>}
      {step === 2 && <>
        <p>{t('Deliver to {address}. Pay with the card ending {digits}.', { address: [address.name, address.line1, address.city, address.postcode].join(', '), digits: payment.cardNumber.slice(-4) })}</p>
        <ul>{cart.items.map((i) => <li key={i.productId}>{i.qty} × {i.name}, {money(i.priceCents * i.qty, cart.currency)}</li>)}</ul>
        <Form action="Apply code" submit={async (v) => {
          setData(await api<Cart>(priced(v.code)));
          setDiscountCode(v.code);
        }}><Field label="Discount code" name="code" defaultValue={discountCode} /></Form>
        <Totals cart={cart} />
        <Form action="Place order" allowRepeat={isOn('duplicate_order')} submit={async () => {
          try {
            const order = await api<FullOrder>('/orders', 'POST', { address, payment, currency, ...(discountCode ? { discountCode } : {}) }, { 'idempotency-key': key });
            void refreshCart();
            navigate(`/orders/${order.id}`, { state: { placed: true } });
          } catch (e) {
            // A refused order is final, so the next try is a new one. After a lost connection the key stays, so a retry can't buy twice.
            if ((e as { status: number }).status >= 400 && (e as { status: number }).status < 500) setKey(crypto.randomUUID());
            throw e;
          }
        }} />
      </>}
      {step > 0 && <button className="back" onClick={() => setStep(step - 1)}>{t('Back to {step}', { step: t(STEPS[step - 1]) })}</button>}
    </>
  );
}

export function OrderTable({ orders, action }: { orders: Order[]; action?: (o: Order) => React.ReactNode }) {
  const { t, money, day } = useText();
  return (
    <div className="scroll"><table>
      <thead><tr>{['Order', 'Date', 'Status', 'Total'].map((h) => <th scope="col" key={h}>{t(h)}</th>)}{action && <th scope="col">Change status</th>}</tr></thead>
      <tbody>{orders.map((o) => (
        <tr key={o.id} data-testid="order-row">
          <td><Link to={`/orders/${o.id}`}>{t('Order {id}', { id: o.id })}</Link></td><td>{day(o.createdAt)}</td><td>{t(o.status)}</td><td className="num">{money(o.totalCents, o.currency)}</td>
          {action && <td>{action(o)}</td>}
        </tr>
      ))}</tbody>
    </table></div>
  );
}

export function Orders() {
  useTitle('Orders');
  const { t } = useText();
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad(() => api<Page<Order>>(`/orders?page=${page}&pageSize=10`), [page]);
  return (
    <>
      <h1>{t('Orders')}</h1>
      {error || !data ? <Loading error={error} retry={reload} />
        : data.total === 0 ? <p>{t('You have no orders yet.')} <Link to="/shop">{t('Go to the shop')}</Link></p>
        : <><OrderTable orders={data.items} /><Pager {...data} go={setPage} /></>}
    </>
  );
}

export function OrderPage() {
  const { id } = useParams();
  const { t, money, day } = useText();
  useTitle(t('Order {id}', { id: id! }));
  const { data: order, error, setData, reload } = useLoad(() => api<FullOrder>(`/orders/${id}`), [id]);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/ws`);
    socket.onmessage = (e) => {
      const event = JSON.parse(e.data);
      if (event.type === 'connected') setLive(true);
      if (event.type === 'order.status' && event.orderId === Number(id)) setData((o) => o && { ...o, status: event.status });
    };
    socket.onclose = () => setLive(false);
    return () => socket.close();
  }, [id]);

  if (error || !order) return <Loading error={error} retry={reload} />;
  return (
    <>
      <Breadcrumbs trail={[['Orders', '/orders']]} here={t('Order {id}', { id: order.id })} />
      <h1>{t('Order {id}', { id: order.id })}</h1>
      <p>{t('Placed {date}. Status:', { date: day(order.createdAt) })} <strong role="status" data-testid="order-status">{t(order.status)}</strong></p>
      <p className="muted" data-testid="live">{t(live ? 'This page updates when the status changes.' : 'Live updates are off. Reload to see changes.')}</p>
      <ul>{order.items.map((i, n) => <li key={n}>{i.qty} × {i.productId ? <Link to={`/products/${i.productId}`}>{i.name}</Link> : i.name}, {money(i.priceCents * i.qty, order.currency)}</li>)}</ul>
      <Totals cart={order} />
      <h2>{t('Delivery address')}</h2>
      <address>{order.address.name}<br />{order.address.line1}<br />{order.address.city}<br />{order.address.postcode}</address>
    </>
  );
}
