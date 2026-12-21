import { useState } from 'react';
import { api, type Flag, type LabFlags } from '../api.ts';
import { Field, Form, Loading, useTitle } from '../components/ui.tsx';
import { useApp, useLoad } from '../state.tsx';

export function Lab() {
  useTitle('Lab');
  const { lab: { flags, mysteryLeft }, setLab, signOut } = useApp();
  const [message, setMessage] = useState('');
  const { data: settings, error, setData: setSettings, reload } = useLoad(() => api<Record<string, number>>('/lab/settings'), []);
  const clock = useLoad(() => api<{ now: string; offsetSeconds: number }>('/lab/clock'), []);
  const groups = [...new Set(flags.map((f) => f.group))];

  async function run(call: Promise<LabFlags>, done: string) {
    setMessage('');
    try { await setLab(await call); setMessage(done); return true; } catch (e) { setMessage((e as Error).message); return false; }
  }
  // Switches flip at once and flip back if the server refuses.
  async function toggle(flag: Flag, on: boolean) {
    void setLab({ flags: flags.map((f) => (f.key === flag.key ? { ...f, on } : f)), mysteryLeft });
    if (!await run(api('/lab/flags', 'PUT', { [flag.key]: on }), `${flag.name}: ${on ? 'on' : 'off'}.`)) void setLab({ flags, mysteryLeft });
  }
  return (
    <>
      <h1>Lab</h1>
      <p>The shop works correctly until you turn a defect on. A good test passes with the defect off and fails with it on.</p>
      <p>Tests can do the same through <code>PUT /api/lab/flags</code> and <code>POST /api/lab/reset</code>. See the <a href="/docs">API docs</a>.</p>
      <p>To give one request its own defects, send the header <code>X-Lab-Flags: idor, latency</code>. It replaces the switches below, so tests with different defects can run side by side.</p>
      <div className="row">
        <button onClick={() => run(api('/lab/flags', 'PUT', Object.fromEntries(flags.map((f) => [f.key, false]))), 'All defects are off.')}>Turn all off</button>
        <button onClick={() => run(api<LabFlags>('/lab/reset', 'POST').then((r) => { signOut(); return r; }), 'Data restored, defects off, everyone logged out.').then(() => { reload(); clock.reload(); })}>Reset all data</button>
      </div>
      <p role="status">{message}</p>
      <section aria-labelledby="clock">
        <h2 id="clock">Time</h2>
        <p>The app thinks it is <strong data-testid="app-time">{clock.data ? new Date(clock.data.now).toISOString().slice(0, 16).replace('T', ' ') : '…'}</strong> UTC. Move it forward to test links, sessions, sales, stock holds and returns that run out.</p>
        <div className="row">
          {([['Forward 11 minutes', 660], ['Forward 1 day', 86400], ['Forward 31 days', 2678400]] as const).map(([label, seconds]) => (
            <button key={label} onClick={async () => { await api('/lab/clock', 'PUT', { offsetSeconds: (clock.data?.offsetSeconds ?? 0) + seconds }).catch((e) => setMessage(e.message)); clock.reload(); }}>{label}</button>
          ))}
          <button onClick={async () => { await api('/lab/clock', 'PUT', { offsetSeconds: 0 }).catch((e) => setMessage(e.message)); clock.reload(); }}>Back to real time</button>
        </div>
      </section>
      <section aria-labelledby="mystery">
        <h2 id="mystery">Mystery defects</h2>
        <p>Turn on defects without being told which, then find them with your tests.</p>
        {mysteryLeft > 0 ? <>
          <p data-testid="mystery-left">{mysteryLeft} hidden {mysteryLeft === 1 ? 'defect' : 'defects'} to find.</p>
          <Form action="Guess" submit={async (v) => {
            const { correct } = await api<{ correct: boolean }>('/lab/mystery/guess', 'POST', { key: v.key });
            await run(api('/lab/flags'), correct ? 'Correct. It is now shown in the list below.' : 'No, that one is not hidden.');
          }}><Field label="Which defect is it?" name="key" options={flags.filter((f) => !f.on && f.perRequest).map((f) => [f.key, f.name])} /></Form>
          <button className="back" onClick={() => run(api('/lab/mystery/reveal', 'POST'), 'The hidden defects are shown in the list below.')}>Give up and show them</button>
        </> : <Form action="Hide defects" submit={async (v) => { await setLab(await api<LabFlags>('/lab/mystery', 'POST', { count: Number(v.count), ...(v.group ? { group: v.group } : {}) })); setMessage('Defects hidden. Good luck.'); }}>
          <div className="settings">
            <Field label="How many" name="count" options={['1', '2', '3', '4', '5']} />
            <Field label="From group" name="group" options={[['', 'Any group'], ...groups]} />
          </div>
        </Form>}
      </section>
      <h2>All defects</h2>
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
