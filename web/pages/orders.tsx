import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { api, type ApiError, type Cart, type FullOrder, type Order, type Page } from '../api.ts';
import { Breadcrumbs, Field, Form, Loading, Pager, ProductImage, Status, useTitle } from '../components/ui.tsx';
import { useLive } from '../live.ts';
import { offlineOn, pendingChanges, queueChange, withPending } from '../offline.ts';
import { LOCALES, useApp, useLoad, useText } from '../state.tsx';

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

function Summary({ children }: { children: React.ReactNode }) {
  const { t } = useText();
  return <section className="summary" aria-labelledby="summary"><h2 id="summary">{t('Order summary')}</h2>{children}</section>;
}

export function CartPage() {
  useTitle('Cart');
  const { refreshCart, currency } = useApp();
  const { t, money, errorText } = useText();
  const { data: saved, error, reload } = useLoad(() => api<Cart>(`/cart?currency=${currency}`), [currency]);
  useEffect(() => { addEventListener('cart-synced', reload); return () => removeEventListener('cart-synced', reload); }, [currency]);
  const [problem, setProblem] = useState<Error | null>(null);
  const cart = saved && withPending(saved);
  const waiting = pendingChanges().length;
  if (error || !cart) return <><h1>{t('Cart')}</h1><Loading error={error} retry={reload} /></>;
  if (!cart.items.length) return <><h1>{t('Cart')}</h1><p>{t('Your cart is empty.')}</p><Link to="/shop">{t('Go to the shop')}</Link></>;

  async function change(id: number, qty: number | null) {
    setProblem(null);
    try {
      await (qty === null ? api(`/cart/items/${id}`, 'DELETE') : api(`/cart/items/${id}`, 'PUT', { qty }));
    } catch (e) {
      const item = cart!.items.find((i) => i.productId === id)!;
      if ((e as ApiError).code === 'network' && offlineOn()) queueChange({ productId: id, name: item.name, priceCents: item.priceCents, qty });
      else setProblem(e as Error);
    }
    reload();
    void refreshCart();
  }
  return (
    <>
      <h1>{t('Cart')}</h1>
      {waiting > 0 && <p role="status" data-testid="offline-waiting">{t('Offline changes waiting to be saved: {n}', { n: waiting })}</p>}
      {problem && <p role="alert" className="error">{errorText(problem)}</p>}
      <div className="split">
      <div className="scroll"><table>
        <thead><tr>{['Product', 'Price', 'Quantity', 'Total', 'Remove'].map((h) => <th scope="col" key={h}>{t(h)}</th>)}</tr></thead>
        <tbody>{cart.items.map((i) => (
          <tr key={i.productId}>
            <td><Link className="item" to={`/products/${i.productId}`}><ProductImage id={i.productId} name="" />{i.name}</Link></td>
            <td className="num" data-label={t('Price')}>{money(i.priceCents, cart.currency)}</td>
            <td data-label={t('Quantity')}><select aria-label={t('Quantity of {name}', { name: i.name })} value={i.qty} onChange={(e) => change(i.productId, Number(e.target.value))}>
              {[...new Set([...Array.from({ length: Math.min(10, i.stock) }, (_, n) => n + 1), i.qty])].map((n) => <option key={n}>{n}</option>)}
            </select></td>
            <td className="num" data-label={t('Total')}>{money(i.priceCents * i.qty, cart.currency)}</td>
            <td><button aria-label={t('Remove {name}', { name: i.name })} onClick={() => change(i.productId, null)}>{t('Remove')}</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      <Summary>
        <Totals cart={cart} delivery={false} />
        <Link className="button primary" to="/checkout">{t('Check out')}</Link>
      </Summary>
      </div>
    </>
  );
}

const STEPS = ['Address', 'Payment', 'Review'];
const REGIONS: [string, string][] = [['mainland', 'Mainland'], ['islands', 'Islands'], ['international', 'International']];
/** Slots are in UK time. The defect formats them in the browser's own time zone but still says UK time. */
function useSlotText() {
  const { isOn } = useApp();
  const { t, lang } = useText();
  const zone = isOn('slot_timezone_bug') ? {} : { timeZone: 'Europe/London' };
  const locale = LOCALES[lang];
  const day = new Intl.DateTimeFormat(locale, { ...zone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const hour = new Intl.DateTimeFormat(locale, { ...zone, hour: '2-digit', minute: '2-digit' });
  return (start: string, end: string) => `${day.format(new Date(start))}–${hour.format(new Date(end))} ${t('UK time')}`;
}

const splitCodes = (text: string) => text.split(',').map((c) => c.trim()).filter(Boolean);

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
  const priced = (code: string) => `/cart?currency=${currency}&region=${address.region}${splitCodes(code).map((c) => `&discountCode=${encodeURIComponent(c)}`).join('')}`;
  const { data: cart, error, setData, reload } = useLoad(() => api<Cart>(priced(discountCode)), [currency, address.region]);
  const heading = useRef<HTMLHeadingElement>(null);
  const slots = useLoad(() => api<{ start: string; end: string; left: number }[]>('/delivery/slots'), []);
  const slotText = useSlotText();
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
      <Hold />
      <ol className="steps">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined}>{t(s)}</li>)}</ol>
      <div className="split">
        <div>
          <h2 ref={heading} tabIndex={-1}>{t(STEPS[step])}</h2>
          {step === 0 && <Form key="address" action="Continue to payment" submit={async (v) => { setAddress(v); setStep(1); }}>
            <Field label="Full name" name="name" autoComplete="name" defaultValue={address.name} required maxLength={100} />
            <Field label="Address" name="line1" autoComplete="address-line1" defaultValue={address.line1} required maxLength={200} />
            <Field label="City" name="city" autoComplete="address-level2" defaultValue={address.city} required maxLength={100} />
            <Field label="Postcode" name="postcode" autoComplete="postal-code" defaultValue={address.postcode} required minLength={3} maxLength={12} />
            <Field label="Deliver to" name="region" defaultValue={address.region} options={REGIONS} />
            <Field label="Delivery slot" name="slot" defaultValue={address.slot ?? ''} hint="Not for international delivery."
              options={[['', 'Any time'], ...(slots.data ?? []).filter((s) => s.left > 0).map((s): [string, string] => [s.start, `${slotText(s.start, s.end)} (${t('{n} left', { n: s.left })})`])]} />
          </Form>}
          {step === 1 && <Form key="payment" action="Continue to review" submit={async (v) => { setPayment({ ...v, cardNumber: v.cardNumber.replaceAll(' ', '') }); setStep(2); }}>
            <p>{t('Payment is fake. Use 4242 4242 4242 4242 to pay, or 4000 0000 0000 0002 to be declined.')}</p>
            <Field label="Card number" name="cardNumber" inputMode="numeric" defaultValue={payment.cardNumber} required pattern="(\d ?){16}" title="16 digits" />
            <Field label="Expiry" name="expiry" placeholder="MM/YY" defaultValue={payment.expiry} required pattern="(0[1-9]|1[0-2])/\d{2}" title="MM/YY" />
            <Field label="Security code" name="cvc" inputMode="numeric" defaultValue={payment.cvc} required pattern="\d{3}" title="3 digits" />
          </Form>}
          {step === 2 && <>
            <p>{t('Deliver to {address}. Pay with the card ending {digits}.', { address: [address.name, address.line1, address.city, address.postcode].join(', '), digits: payment.cardNumber.slice(-4) })}</p>
            {address.slot && <p data-testid="review-slot">{t('Delivery slot')}: {slotText(address.slot, new Date(Date.parse(address.slot) + 7200e3).toISOString())}</p>}
            <Form action="Apply code" submit={async (v) => {
              setData(await api<Cart>(priced(v.code)));
              setDiscountCode(v.code);
            }}><Field label="Discount codes" name="code" defaultValue={discountCode} hint="Separate several codes with commas." /></Form>
          </>}
        </div>
        <Summary>
          <ul>{cart.items.map((i) => <li key={i.productId}>{i.qty} × {i.name}, {money(i.priceCents * i.qty, cart.currency)}</li>)}</ul>
          {/* Delivery depends on the address, so the first step leaves it out. */}
          <Totals cart={cart} delivery={step > 0} />
          {step === 2 && <Form action="Place order" allowRepeat={isOn('duplicate_order')} submit={async () => {
            try {
              const { slot, ...where } = address;
              const order = await api<FullOrder>('/orders', 'POST', { address: where, payment, currency, discountCode: splitCodes(discountCode), ...(slot ? { deliverySlot: slot } : {}) }, { 'idempotency-key': key });
              void refreshCart();
              navigate(`/orders/${order.id}`, { state: { placed: true } });
            } catch (e) {
              // A refused order is final, so the next try is a new one. After a lost connection the key stays, so a retry can't buy twice.
              if ((e as { status: number }).status >= 400 && (e as { status: number }).status < 500) setKey(crypto.randomUUID());
              throw e;
            }
          }} />}
        </Summary>
      </div>
      {step > 0 && <button className="back" onClick={() => setStep(step - 1)}>{t('Back to {step}', { step: t(STEPS[step - 1]) })}</button>}
    </>
  );
}

/** Holds the cart's stock while the shopper checks out, and counts down. */
function Hold() {
  const { t, errorText } = useText();
  const { data, error, reload } = useLoad(() => api<{ secondsLeft: number }>('/checkout/hold', 'POST'), []);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!data) return;
    const end = Date.now() + data.secondsLeft * 1000;
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [data]);
  if (error) return <p role="alert" className="error">{errorText(error)}</p>;
  if (!data) return null;
  if (!left) return <p role="status" data-testid="hold">{t('Your items are no longer held.')} <button onClick={reload}>{t('Hold them again')}</button></p>;
  return <p data-testid="hold">{t('Your items are held for {time}.', { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })}</p>;
}

export function OrderTable({ orders, action }: { orders: Order[]; action?: (o: Order) => React.ReactNode }) {
  const { t, money, day } = useText();
  return (
    <div className="scroll"><table>
      <thead><tr>{['Order', 'Date', 'Status', 'Total'].map((h) => <th scope="col" key={h}>{t(h)}</th>)}{action && <th scope="col">Change status</th>}</tr></thead>
      <tbody>{orders.map((o) => (
        <tr key={o.id} data-testid="order-row">
          <td><Link to={`/orders/${o.id}`}>{t('Order {id}', { id: o.id })}</Link></td><td data-label={t('Date')}>{day(o.createdAt)}</td><td data-label={t('Status')}><Status status={o.status} /></td><td className="num" data-label={t('Total')}>{money(o.totalCents, o.currency)}</td>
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
  const slotText = useSlotText();
  useTitle(t('Order {id}', { id: id! }));
  const { data: order, error, setData, reload } = useLoad(() => api<FullOrder>(`/orders/${id}`), [id]);
  const live = useLive((e) => { if (e.type === 'order.status' && e.orderId === Number(id)) setData((o) => o && { ...o, status: e.status }); });

  if (error || !order) return <Loading error={error} retry={reload} />;
  return (
    <>
      <Breadcrumbs trail={[['Orders', '/orders']]} here={t('Order {id}', { id: order.id })} />
      <h1>{t('Order {id}', { id: order.id })}</h1>
      <p>{t('Placed {date}. Status:', { date: day(order.createdAt) })} <Status status={order.status} role="status" data-testid="order-status" /></p>
      <p className="muted" data-testid="live">{t(live ? 'This page updates when the status changes.' : 'Live updates are off. Reload to see changes.')}</p>
      <ul>{order.items.map((i, n) => <li key={n}>{i.qty} × {i.productId ? <Link to={`/products/${i.productId}`}>{i.name}</Link> : i.name}, {money(i.priceCents * i.qty, order.currency)}</li>)}</ul>
      <Totals cart={order} />
      {order.status === 'pending' && <p>{t('Your bank has not answered yet. This can take a minute.')}</p>}
      {order.status === 'payment_failed' && <p>{t('Your payment did not go through. The items are back in your cart.')}</p>}
      {order.refundedCents > 0 && <p>{t('Paid back: {amount}', { amount: money(order.refundedCents, order.currency) })}</p>}
      <Returns order={order} reload={reload} />
      {!['pending', 'payment_failed'].includes(order.status) && <p><a href={`/api/orders/${order.id}/invoice.pdf`} download>{t('Download invoice (PDF)')}</a></p>}
      <h2>{t('Delivery address')}</h2>
      {order.deliverySlot && <p data-testid="delivery-slot">{t('Delivery slot')}: {slotText(order.deliverySlot, new Date(Date.parse(order.deliverySlot) + 7200e3).toISOString())}</p>}
      <address>{order.address.name}<br />{order.address.line1}<br />{order.address.city}<br />{order.address.postcode}</address>
    </>
  );
}

function Returns({ order, reload }: { order: FullOrder; reload: () => void }) {
  const { user } = useApp();
  const { t, money, day } = useText();
  const returned = (itemId: number) => order.returns.filter((r) => r.status !== 'rejected').flatMap((r) => r.items).filter((i) => i.orderItemId === itemId).reduce((n, i) => n + i.qty, 0);
  const left = order.items.map((i) => ({ ...i, left: i.qty - returned(i.id) })).filter((i) => i.left > 0);
  const canAsk = order.status === 'delivered' && order.userId === user!.id && left.length > 0;
  if (!canAsk && !order.returns.length) return null;
  return (
    <section aria-labelledby="returns">
      <h2 id="returns">{t('Returns')}</h2>
      <ul>{order.returns.map((r) => (
        <li key={r.id} data-testid="return">{day(r.createdAt)}: <Status status={r.status} />{r.refundCents !== null && `, ${money(r.refundCents, order.currency)}`}</li>
      ))}</ul>
      {canAsk && <Form action="Ask to return" submit={async (v, form) => {
        const items = left.map((i) => ({ orderItemId: i.id, qty: Number(v[`item-${i.id}`]) })).filter((i) => i.qty > 0);
        if (!items.length) throw new Error(t('Choose at least one item to return.'));
        await api(`/orders/${order.id}/returns`, 'POST', { items, reason: v.reason });
        form.reset();
        reload();
      }}>
        {left.map((i) => <Field key={i.id} label={i.name} name={`item-${i.id}`} options={Array.from({ length: i.left + 1 }, (_, n) => String(n))} />)}
        <Field label="Reason" name="reason" required maxLength={500} />
      </Form>}
    </section>
  );
}
