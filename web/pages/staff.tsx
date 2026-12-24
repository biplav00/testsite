// Admin pages for returns, chats, users and imports.
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, type Page, type Return, type User } from '../api.ts';
import { Chat } from '../components/chat.tsx';
import { Breadcrumbs, Field, Form, Loading, Pager, Status, useTitle } from '../components/ui.tsx';
import { useLive } from '../live.ts';
import { useApp, useLoad, useText } from '../state.tsx';

export function AdminReturns() {
  useTitle('Admin: Returns');
  const { money, day } = useText();
  const [status, setStatus] = useState('requested');
  const [page, setPage] = useState(1);
  const [problem, setProblem] = useState('');
  const { data, error, reload } = useLoad(() => api<Page<Return>>(`/admin/returns?pageSize=20&page=${page}${status && `&status=${status}`}`), [status, page]);
  return (
    <>
      <h1>Returns</h1>
      <Field label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={['requested', 'approved', 'rejected', ['', 'All']]} />
      {problem && <p role="alert" className="error">{problem}</p>}
      {!data ? <Loading error={error} retry={reload} /> : data.total === 0 ? <p>No returns here.</p> : <>
        <div className="scroll"><table>
          <thead><tr>{['Return', 'Order', 'Date', 'Items', 'Reason', 'Status', 'Decision'].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
          <tbody>{data.items.map((r) => (
            <tr key={r.id} data-testid="return-row">
              <td data-label="Return">{r.id}</td><td data-label="Order"><Link to={`/orders/${r.orderId}`}>Order {r.orderId}</Link></td><td data-label="Date">{day(r.createdAt)}</td>
              <td data-label="Items">{r.items.map((i) => `${i.qty} × ${i.name}`).join('; ')}</td><td data-label="Reason">{r.reason}</td>
              <td data-label="Status"><Status status={r.status} />{r.refundCents !== null && `, ${money(r.refundCents, r.currency)}`}</td>
              <td>{r.status === 'requested' && <span className="row">{['approved', 'rejected'].map((s) => (
                <button key={s} aria-label={`${s === 'approved' ? 'Approve' : 'Reject'} return ${r.id}`} onClick={async () => {
                  setProblem('');
                  await api(`/admin/returns/${r.id}`, 'PATCH', { status: s }).catch((e) => setProblem(e.message));
                  reload();
                }}>{s === 'approved' ? 'Approve' : 'Reject'}</button>
              ))}</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <Pager {...data} go={setPage} />
      </>}
    </>
  );
}

type Thread = { customerId: number; name: string; lastMessage: string; waiting: boolean };
export function AdminChats() {
  useTitle('Admin: Chats');
  const { data, error, reload } = useLoad(() => api<Thread[]>('/admin/chats'), []);
  useLive((e) => { if (e.type === 'chat.message') reload(); });
  return (
    <>
      <h1>Chats</h1>
      {!data ? <Loading error={error} retry={reload} /> : !data.length ? <p>No customer has written yet.</p> : (
        <ul className="reviews">{data.map((c) => (
          <li key={c.customerId} data-testid="chat-row"><Link to={`/admin/chats/${c.customerId}`}>{c.name}</Link>{c.waiting && <strong> Waiting for an answer</strong>}<p>{c.lastMessage}</p></li>
        ))}</ul>
      )}
    </>
  );
}

export function AdminChat() {
  const id = Number(useParams().id);
  useTitle(`Admin: Chat ${id}`);
  return <><Breadcrumbs trail={[['Chats', '/admin/chats']]} here={`Customer ${id}`} /><h1>Chat with customer {id}</h1><Chat key={id} path={`/admin/chats/${id}/messages`} customerId={id} /></>;
}

export function AdminUsers() {
  useTitle('Admin: Users');
  const { user: me } = useApp();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState('');
  const { data, error, reload } = useLoad(() => api<Page<User>>(`/admin/users?pageSize=20&page=${page}&q=${encodeURIComponent(q)}`), [q, page]);
  return (
    <>
      <h1>Users</h1>
      <Form className="inline" action="Search" submit={async (v) => { setQ(v.q); setPage(1); }}><Field label="Search users" name="q" type="search" /></Form>
      <p role="status">{message}</p>
      {!data ? <Loading error={error} retry={reload} /> : <>
        <div className="scroll"><table>
          <thead><tr>{['Name', 'Email', 'Role'].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
          <tbody>{data.items.map((u) => (
            <tr key={u.id} data-testid="user-row"><td>{u.name}</td><td data-label="Email">{u.email}</td><td data-label="Role">{u.id === me!.id ? `${u.role} (you)` : (
              <select aria-label={`Role of ${u.email}`} value={u.role} onChange={async (e) => {
                const role = e.target.value;
                await api(`/admin/users/${u.id}`, 'PATCH', { role }).then(() => setMessage(`${u.name} is now ${role}.`), (err) => setMessage(err.message));
                reload();
              }}>{['customer', 'support', 'warehouse', 'admin'].map((r) => <option key={r}>{r}</option>)}</select>
            )}</td></tr>
          ))}</tbody>
        </table></div>
        <Pager {...data} go={setPage} />
      </>}
    </>
  );
}

type Result = { created: number; updated: number; errors: { line: number; message: string }[]; dryRun: boolean };
export function AdminImport() {
  useTitle('Admin: Import products');
  const [result, setResult] = useState<Result | null>(null);
  return (
    <>
      <Breadcrumbs trail={[['Products', '/admin/products']]} here="Import" />
      <h1>Import products</h1>
      <p>Upload a CSV file whose first line is <code>sku,name,description,category,price,stock</code>. A known SKU is updated and a new one is added. Rows with problems are skipped.</p>
      <Form action="Upload" submit={async (v, form) => {
        setResult(null);
        const dryRun = v.check === 'yes';
        const body = new FormData();
        body.append('file', new FormData(form).get('file')!);
        setResult({ ...await api<Result>(`/admin/products/import?dryRun=${dryRun}`, 'POST', body), dryRun });
      }}>
        <Field label="CSV file" name="file" type="file" accept=".csv,text/csv" required hint="Up to 2 MB and 5000 products." />
        <label className="check"><input type="checkbox" name="check" value="yes" /> Only check the file</label>
      </Form>
      {result && <section aria-label="Result">
        <p role="status" data-testid="import-result">{result.dryRun ? 'Checked, nothing saved. ' : ''}{result.created} new, {result.updated} updated, {result.errors.length} skipped.</p>
        {result.errors.length > 0 && <ul>{result.errors.map((e) => <li key={e.line} data-testid="import-error">Line {e.line}: {e.message}</li>)}</ul>}
      </section>}
    </>
  );
}
