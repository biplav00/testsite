import { useEffect, useRef, useState } from 'react';
import { useApp } from './state.tsx';

let next = 0;
/** Shows a short message in the corner. It goes away by itself. */
export const toast = (text: string) => dispatchEvent(new CustomEvent('toast', { detail: text }));

export function Toasts() {
  const { isOn } = useApp();
  const fast = useRef(false);
  fast.current = isOn('toast_too_fast');
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  useEffect(() => {
    const show = (e: Event) => {
      const id = ++next;
      setItems((list) => [...list, { id, text: (e as CustomEvent<string>).detail }]);
      setTimeout(() => setItems((list) => list.filter((i) => i.id !== id)), fast.current ? 800 : 6000);
    };
    addEventListener('toast', show);
    return () => removeEventListener('toast', show);
  }, []);
  // Always in the page, so screen readers announce what is added to it.
  return <div className="toasts" role="status" aria-live="polite">{items.map((i) => <p key={i.id} className="toast" data-testid="toast">{i.text}</p>)}</div>;
}
