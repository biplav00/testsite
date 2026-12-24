import { useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useNavigate, useParams } from 'react-router';
import type { Currency } from '../i18n.ts';
import { api, type Order, type Page, type Product } from '../api.ts';
import { Breadcrumbs, Field, Form, Loading, Pager, ProductImage, useTitle } from '../components/ui.tsx';
import { useApp, useLoad, useText } from '../state.tsx';
import { OrderTable } from './orders.tsx';

const SECTIONS = [
  ['Products', '/admin/products', 'products:write'], ['Orders', '/admin/orders', 'orders:read'], ['Returns', '/admin/returns', 'returns:decide'],
  ['Chats', '/admin/chats', 'chat:answer'], ['Users', '/admin/users', 'users:manage'], ['Reports', '/admin/reports', 'reports:read'],
];
/** Opens the first section this person may use. */
export function AdminHome() {
  const { can } = useApp();
  return <Navigate to={SECTIONS.find(([, , permission]) => can(permission))![1]} replace />;
}

/** Shared frame for every admin page. Each section and form has its own URL. */
export function AdminLayout() {
  const { can } = useApp();
  return (
    <>
      <p className="eyebrow">Admin</p>
      <nav aria-label="Admin sections" className="tabs">
        {SECTIONS.filter(([, , permission]) => can(permission)).map(([name, to]) => <NavLink key={to} to={to}>{name}</NavLink>)}
      </nav>
      <Outlet />
    </>
  );
}

export function AdminProducts() {
  useTitle('Admin: Products');
  const { money } = useText();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [removing, setRemoving] = useState<Product | null>(null);
  const { data, error, reload } = useLoad(() => api<Page<Product>>(`/products?sort=newest&pageSize=20&page=${page}&q=${encodeURIComponent(q)}`), [q, page]);
  return (
    <>
      <h1>Products</h1>
      <Form className="inline" action="Search" submit={async (v) => { setQ(v.q); setPage(1); }}><Field label="Search products" name="q" type="search" /></Form>
      <p><Link className="button" to="/admin/products/new">Add product</Link> <Link className="button" to="/admin/products/import">Import from CSV</Link></p>
      {removing && <dialog ref={(d) => { if (d && !d.open) d.showModal(); }} aria-labelledby="remove-title" onClose={() => setRemoving(null)}>
        <h2 id="remove-title">Delete {removing.name}?</h2>
        <p>Its reviews are deleted too. Past orders keep the product name.</p>
        {/* The safe choice comes first, so it gets the focus. */}
        <div className="row">
          <form method="dialog"><button>Keep it</button></form>
          <Form danger action="Delete product" submit={async () => { await api(`/admin/products/${removing.id}`, 'DELETE'); setRemoving(null); reload(); }} />
        </div>
      </dialog>}
      {!data ? <Loading error={error} retry={reload} /> : <>
        <div className="scroll"><table>
          <thead><tr><th scope="col">SKU</th><th scope="col">Name</th><th scope="col">Price</th><th scope="col">Stock</th><th scope="col">Actions</th></tr></thead>
          <tbody>{data.items.map((p) => (
            <tr key={p.id} data-testid="product-row"><td data-label="SKU">{p.sku}</td><td data-label="Name">{p.name}</td><td className="num" data-label="Price">{money(p.priceCents, p.currency)}</td><td className="num" data-label="Stock">{p.stock}</td>
              <td className="row"><Link className="button" aria-label={`Edit ${p.name}`} to={`/admin/products/${p.id}`}>Edit</Link><button className="danger" aria-label={`Delete ${p.name}`} onClick={() => setRemoving(p)}>Delete</button></td></tr>
          ))}</tbody>
        </table></div>
        <Pager {...data} go={setPage} />
      </>}
    </>
  );
}

export function EditProduct() {
  const { id } = useParams();
  const { data, error, reload } = useLoad(() => api<Product>(`/products/${id}`), [id]);
  return data ? <Editor product={data} /> : <Loading error={error} retry={reload} />;
}

export function Editor({ product }: { product: Product | null }) {
  const navigate = useNavigate();
  const title = product ? `Edit ${product.name}` : 'Add product';
  useTitle(title);
  const [version, setVersion] = useState(() => Date.now());
  return (
    <>
      <Breadcrumbs trail={[['Products', '/admin/products']]} here={title} />
      <h1>{title}</h1>
      <Form action="Save product" submit={async (v) => {
        const body = { ...v, priceCents: Math.round(Number(v.price) * 100), stock: Number(v.stock) };
        await (product ? api(`/admin/products/${product.id}`, 'PUT', body) : api('/admin/products', 'POST', body));
        navigate('/admin/products');
      }}>
        <Field label="Name" name="name" defaultValue={product?.name} required maxLength={200} />
        <Field label="SKU" name="sku" defaultValue={product?.sku} required maxLength={40} />
        <Field label="Category" name="category" defaultValue={product?.category} required maxLength={60} />
        <Field label="Description" name="description" defaultValue={product?.description} multiline maxLength={2000} />
        <Field label="Price in dollars" name="price" type="number" step="0.01" min="0.01" defaultValue={product ? (product.priceCents / 100).toFixed(2) : ''} required />
        <Field label="Stock" name="stock" type="number" min="0" defaultValue={product?.stock ?? 0} required />
      </Form>
      {product && <>
        <h2>Image</h2>
        <ProductImage id={product.id} name={product.name} version={version} />
        <Form action="Upload image" submit={async (_, form) => { await api(`/admin/products/${product.id}/image`, 'POST', new FormData(form)); setVersion(Date.now()); form.reset(); }}>
          <Field label="Image file" name="image" type="file" accept="image/png,image/jpeg,image/webp" required hint="PNG, JPEG or WebP, up to 2 MB." />
        </Form>
      </>}
    </>
  );
}

const NEXT: Record<string, [status: string, permission: string][]> = { paid: [['shipped', 'orders:ship'], ['cancelled', 'orders:cancel']], shipped: [['delivered', 'orders:ship']] };
export function AdminOrders() {
  useTitle('Admin: Orders');
  const { can } = useApp();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [problem, setProblem] = useState('');
  const { data, error, reload } = useLoad(() => api<Page<Order>>(`/admin/orders?pageSize=20&page=${page}${status && `&status=${status}`}`), [status, page]);
  return (
    <>
      <h1>Orders</h1>
      <div className="row">
        <Field label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={[['', 'All'], 'pending', 'paid', 'shipped', 'delivered', 'cancelled', ['payment_failed', 'payment failed']]} />
        <a className="button" href="/api/admin/orders.csv" download>Export CSV</a>
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
      {!data ? <Loading error={error} retry={reload} /> : <>
        <OrderTable orders={data.items} action={(o) => <span className="row">{(NEXT[o.status] ?? []).filter(([, permission]) => can(permission)).map(([s]) => (
          <button key={s} className={s === 'cancelled' ? 'danger' : undefined} aria-label={`Mark order ${o.id} ${s}`} onClick={async () => {
            setProblem('');
            await api(`/admin/orders/${o.id}`, 'PATCH', { status: s }).catch((e) => setProblem(e.message));
            reload();
          }}>Mark {s}</button>
        ))}</span>} />
        <Pager {...data} go={setPage} />
      </>}
    </>
  );
}

type Report = { id: number; status: string; result: { orders: number; revenue: { currency: Currency; totalCents: number }[]; topProducts: { name: string; sold: number }[] } | null };
export function AdminReports() {
  useTitle('Admin: Reports');
  const { money } = useText();
  const [report, setReport] = useState<Report | null>(null);
  return (
    <>
      <h1>Sales report</h1>
      <Form action="Create report" submit={async () => {
        let r = await api<Report>('/admin/reports', 'POST');
        setReport(r);
        while (r.status === 'queued' || r.status === 'running') {
          await new Promise((done) => setTimeout(done, 500));
          r = await api<Report>(`/admin/reports/${r.id}`);
          setReport(r);
        }
      }} />
      {report && <p role="status" data-testid="report-status">Report {report.id}: {report.status}</p>}
      {report?.result && <>
        <p>{report.result.orders} orders, {report.result.revenue.map((r) => money(r.totalCents, r.currency)).join(' and ')} in sales.</p>
        <h2>Best sellers</h2>
        <ol>{report.result.topProducts.map((p) => <li key={p.name}>{p.name}, {p.sold} sold</li>)}</ol>
      </>}
    </>
  );
}
