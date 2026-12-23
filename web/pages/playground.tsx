import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Page, type Product } from '../api.ts';
import { Field, useTitle } from '../components/ui.tsx';

const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="play" aria-label={title}><h2>{title}</h2>{children}</section>;

class ShadowCounter extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>button { font: inherit; padding: 8px 14px; }</style><button>Add one</button> <span role="status">0</span>';
    const count = root.querySelector('span')!;
    root.querySelector('button')!.addEventListener('click', () => { count.textContent = String(Number(count.textContent) + 1); });
  }
}
customElements.get('shadow-counter') ?? customElements.define('shadow-counter', ShadowCounter);

function ShadowDom() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => { host.current!.replaceChildren(document.createElement('shadow-counter')); }, []);
  return <div ref={host} />;
}

function DragList() {
  const [items, setItems] = useState(['Measure', 'Mark', 'Cut', 'Sand', 'Finish']);
  const [dragged, setDragged] = useState<number | null>(null);
  function move(from: number, to: number) {
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    setItems(next);
  }
  return (
    <ol className="drag" data-testid="drag-list">{items.map((item, i) => (
      <li key={item} draggable onDragStart={() => setDragged(i)} onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); if (dragged !== null) move(dragged, i); setDragged(null); }}>
        <span>{item}</span>
        <button aria-label={`Move ${item} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>Up</button>
        <button aria-label={`Move ${item} down`} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>Down</button>
      </li>
    ))}</ol>
  );
}

function Dialogs() {
  const modal = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState('');
  return (
    <>
      <div className="row">
        <button onClick={() => { alert('This is an alert.'); setResult('Alert closed'); }}>Alert</button>
        <button onClick={() => setResult(confirm('Continue?') ? 'Confirmed' : 'Cancelled')}>Confirm</button>
        <button onClick={() => setResult(`Prompt: ${prompt('Your name?') ?? 'cancelled'}`)}>Prompt</button>
        <button onClick={() => modal.current!.showModal()}>Open dialog</button>
      </div>
      <dialog ref={modal} aria-labelledby="dialog-title" onClose={() => setResult(`Dialog: ${modal.current!.returnValue || 'dismissed'}`)}>
        <form method="dialog"><h3 id="dialog-title">Save changes?</h3><div className="row"><button value="saved" className="primary">Save</button><button value="discarded">Discard</button></div></form>
      </dialog>
      <p role="status" data-testid="dialog-result">{result}</p>
    </>
  );
}

function DatePicker() {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date(2026, 0, 1));
  const [picked, setPicked] = useState('');
  const title = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const blanks = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const go = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (
    <>
      <div className="row">
        <Field label="Native date" type="date" name="native" />
        <div className="field"><label htmlFor="custom-date">Custom date</label><input id="custom-date" readOnly value={picked} placeholder="Choose a date" onClick={() => setOpen(true)} onKeyDown={(e) => e.key === 'Enter' && setOpen(true)} /></div>
      </div>
      {open && <div role="dialog" aria-label="Choose a date" className="calendar" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
        <div className="row"><button aria-label="Previous month" onClick={() => go(-1)}>‹</button><strong aria-live="polite">{title}</strong><button aria-label="Next month" onClick={() => go(1)}>›</button></div>
        <div className="days">{Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => <button key={i} aria-label={`${i + 1} ${title}`} onClick={() => { setPicked(`${i + 1} ${title}`); setOpen(false); }}>{i + 1}</button>)}</div>
      </div>}
    </>
  );
}

function Delayed() {
  const [shown, setShown] = useState<'no' | 'wait' | 'yes'>('no');
  const [enabled, setEnabled] = useState(false);
  return (
    <>
      <div className="row">
        <button onClick={() => { setShown('wait'); setTimeout(() => setShown('yes'), 1000 + Math.random() * 3000); }}>Show message later</button>
        <button onClick={() => setTimeout(() => setEnabled(true), 2000)}>Enable button later</button>
        <button disabled={!enabled}>Late button</button>
      </div>
      {shown === 'wait' && <p role="status">Waiting…</p>}
      {shown === 'yes' && <p data-testid="late-message">The message arrived.</p>}
    </>
  );
}

function InfiniteList() {
  const [items, setItems] = useState<Product[]>([]);
  const [failed, setFailed] = useState(false);
  const page = useRef(0);
  const busy = useRef(false);
  async function more() {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      const next = await api<Page<Product>>(`/products?pageSize=20&page=${page.current + 1}`);
      page.current++;
      setItems((old) => [...old, ...next.items]);
    } catch { setFailed(true); }
    busy.current = false;
  }
  useEffect(() => { void more(); }, []);
  return (
    <>
      <ul className="infinite" tabIndex={0} aria-label="Products that load as you scroll" onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) void more();
      }}>{items.map((p, i) => <li key={i}>{p.name}</li>)}</ul>
      <p role="status" data-testid="infinite-count">{items.length} loaded</p>
      {failed && <button onClick={more}>Try again</button>}
    </>
  );
}

function HoverMenu() {
  const [choice, setChoice] = useState('');
  return (
    <>
      <div className="hover"><button aria-haspopup="true">Hover for options</button>
        <div className="menu">{['Rename', 'Duplicate', 'Archive'].map((c) => <button key={c} onClick={() => setChoice(c)}>{c}</button>)}</div></div>
      <p role="status" data-testid="hover-choice">{choice && `Chosen: ${choice}`}</p>
    </>
  );
}

/** Ten thousand rows, but only the ones in view exist in the page. */
function LongList() {
  const [ROW, COUNT, HEIGHT] = [32, 10_000, 320];
  const [top, setTop] = useState(0);
  const first = Math.floor(top / ROW);
  const rows = Array.from({ length: Math.min(COUNT - first, Math.ceil(HEIGHT / ROW) + 1) }, (_, i) => first + i);
  return (
    <>
      <p>Scroll to find a part. Rows far away are not in the page until you get near them.</p>
      <div className="virtual" role="list" aria-label="Parts" tabIndex={0} style={{ height: HEIGHT }} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
        <div style={{ height: COUNT * ROW }}>
          {rows.map((n) => <div role="listitem" key={n} aria-setsize={COUNT} aria-posinset={n + 1} style={{ top: n * ROW, height: ROW }}>Part {n + 1}</div>)}
        </div>
      </div>
    </>
  );
}

/** Slides in over 0.6 seconds. Clicking during the slide can miss. */
function Animated() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <>
      <button aria-expanded={open} aria-controls="slide-panel" onClick={() => setOpen(!open)}>{open ? 'Close panel' : 'Open panel'}</button>
      <div id="slide-panel" className="panel" data-state={open ? 'open' : 'closed'}><button onClick={() => setSaved(true)}>Save settings</button></div>
      <p role="status">{saved && 'Settings saved.'}</p>
    </>
  );
}

export function Playground() {
  useTitle('Playground');
  return (
    <>
      <h1>Playground</h1>
      <p>Page elements that are awkward to automate, one of each.</p>
      <Section title="Delayed elements"><Delayed /></Section>
      <Section title="Dialogs"><Dialogs /></Section>
      <Section title="Drag and drop"><DragList /></Section>
      <Section title="Date picker"><DatePicker /></Section>
      <Section title="Hover menu"><HoverMenu /></Section>
      <Section title="Infinite scroll"><InfiniteList /></Section>
      <Section title="Shadow DOM"><ShadowDom /></Section>
      <Section title="Long list"><LongList /></Section>
      <Section title="Animation"><Animated /></Section>
      <Section title="Frame"><iframe title="Playground frame" src="/frame.html" /></Section>
      <Section title="New tab"><a href="/frame.html" target="_blank" rel="noopener">Open in a new tab</a></Section>
    </>
  );
}
