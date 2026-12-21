import { useState } from 'react';
import { api, type Flag } from '../api.ts';
import { Field, Form, Loading, useTitle } from '../components/ui.tsx';
import { useApp, useLoad } from '../state.tsx';

export function Lab() {
  useTitle('Lab');
  const { flags, setFlags, signOut } = useApp();
  const [message, setMessage] = useState('');
  const { data: settings, error, setData: setSettings, reload } = useLoad(() => api<Record<string, number>>('/lab/settings'), []);
  const groups = [...new Set(flags.map((f) => f.group))];

  async function run(call: Promise<{ flags: Flag[] }>, done: string) {
    setMessage('');
    try { setFlags((await call).flags); setMessage(done); return true; } catch (e) { setMessage((e as Error).message); return false; }
  }
  // Switches flip at once and flip back if the server refuses.
  async function toggle(flag: Flag, on: boolean) {
    setFlags(flags.map((f) => (f.key === flag.key ? { ...f, on } : f)));
    if (!await run(api('/lab/flags', 'PUT', { [flag.key]: on }), `${flag.name}: ${on ? 'on' : 'off'}.`)) setFlags(flags);
  }
  return (
    <>
      <h1>Lab</h1>
      <p>The shop works correctly until you turn a defect on. A good test passes with the defect off and fails with it on.</p>
      <p>Tests can do the same through <code>PUT /api/lab/flags</code> and <code>POST /api/lab/reset</code>. See the <a href="/docs">API docs</a>.</p>
      <p>To give one request its own defects, send the header <code>X-Lab-Flags: idor, latency</code>. It replaces the switches below, so tests with different defects can run side by side.</p>
      <div className="row">
        <button onClick={() => run(api('/lab/flags', 'PUT', Object.fromEntries(flags.map((f) => [f.key, false]))), 'All defects are off.')}>Turn all off</button>
        <button onClick={() => run(api<{ flags: Flag[] }>('/lab/reset', 'POST').then((r) => { signOut(); return r; }), 'Data restored, defects off, everyone logged out.').then(reload)}>Reset all data</button>
      </div>
      <p role="status">{message}</p>
      {groups.map((group) => (
        <fieldset key={group}>
          <legend>{group}</legend>
          {flags.filter((f) => f.group === group).map((f) => (
            <div className="flag" key={f.key}>
              <input type="checkbox" role="switch" id={f.key} checked={f.on} aria-describedby={`${f.key}-about`}
                onChange={(e) => toggle(f, e.target.checked)} />
              <div><label htmlFor={f.key}>{f.name}</label> <code>{f.key}</code>{!f.perRequest && <small> whole app only</small>}<p id={`${f.key}-about`}>{f.description}</p></div>
            </div>
          ))}
          {group === 'Resilience' && (settings ? <Form key={JSON.stringify(settings)} action="Save strength" submit={async (v) => {
            setSettings(await api('/lab/settings', 'PUT', Object.fromEntries(Object.entries(v).map(([k, n]) => [k, Number(n)]))));
            setMessage('Strength saved.');
          }}>
            <div className="settings">
              <Field label="Shortest delay in ms" name="latencyMinMs" type="number" min={0} max={30000} defaultValue={settings.latencyMinMs} required />
              <Field label="Longest delay in ms" name="latencyMaxMs" type="number" min={0} max={30000} defaultValue={settings.latencyMaxMs} required />
              <Field label="Requests that fail, %" name="errorPercent" type="number" min={0} max={100} defaultValue={settings.errorPercent} required />
              <Field label="Requests dropped, %" name="dropPercent" type="number" min={0} max={100} defaultValue={settings.dropPercent} required />
            </div>
          </Form> : <Loading error={error} retry={reload} />)}
        </fieldset>
      ))}
    </>
  );
}
