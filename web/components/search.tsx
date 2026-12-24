import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api.ts';
import { useApp, useText } from '../state.tsx';

type Suggestion = { id: number; name: string };

/** A search field with suggestions, following the ARIA combobox pattern. */
export function SearchBox() {
  const { isOn } = useApp();
  const { t } = useText();
  const navigate = useNavigate();
  const id = useId();
  const [text, setText] = useState('');
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const latest = useRef(0);

  useEffect(() => {
    const q = text.trim();
    const call = ++latest.current;
    if (q.length < 2) { setItems([]); return; }
    const timer = setTimeout(async () => {
      const found = await api<Suggestion[]>(`/products/suggest?q=${encodeURIComponent(q)}`).catch(() => null);
      // An answer to older text must not replace a newer one. The defect forgets this.
      if (!found || (call !== latest.current && !isOn('stale_suggestions'))) return;
      setItems(found);
      setActive(-1);
      setOpen(true);
    }, 150);
    return () => clearTimeout(timer);
  }, [text]);

  const shown = open && items.length > 0;
  const choose = (s: Suggestion) => navigate(`/products/${s.id}`);
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') { setOpen(false); setActive(-1); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    setOpen(true);
    setActive((a) => (e.key === 'ArrowDown' ? Math.min(items.length - 1, a + 1) : Math.max(-1, a - 1)));
  }
  return (
    <form role="search" className="inline" onSubmit={(e) => { e.preventDefault(); if (shown && active >= 0) choose(items[active]); else navigate(`/shop?q=${encodeURIComponent(text)}`); }}>
      <div className="field combo">
        <label htmlFor={id}>{t('Search products')}</label>
        <input id={id} type="search" role="combobox" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)} aria-expanded={shown} aria-controls={`${id}-list`} aria-autocomplete="list"
          aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined} />
        <ul id={`${id}-list`} role="listbox" aria-label={t('Suggestions')} hidden={!shown}>
          {items.map((s, i) => (
            <li key={s.id} id={`${id}-${i}`} role="option" aria-selected={i === active} data-testid="suggestion"
              onMouseDown={(e) => { e.preventDefault(); choose(s); }}>{s.name}</li>
          ))}
        </ul>
      </div>
      <button className="primary">{t('Search')}</button>
    </form>
  );
}
