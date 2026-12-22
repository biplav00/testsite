import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { useLive, type ChatMessage } from '../live.ts';
import { useText } from '../state.tsx';
import { Field, Form, Loading } from './ui.tsx';

/** One customer's conversation, used by the customer and by staff. */
export function Chat({ path, customerId }: { path: string; customerId: number }) {
  const { t, time } = useText();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const log = useRef<HTMLDivElement>(null);
  // Our own message can arrive twice: as the answer to sending it, and live.
  const add = (list: ChatMessage[]) => setMessages((old) => [...(old ?? []), ...list.filter((m) => !old?.some((o) => o.id === m.id))]);
  const load = () => api<ChatMessage[]>(path).then((all) => { setError(null); setMessages(all); }, setError);
  // Loads on connect rather than on mount, so no message falls between the two.
  const live = useLive((e) => { if (e.type === 'chat.message' && e.message.customerId === customerId) add([e.message]); }, load);
  useEffect(() => { log.current?.scrollTo(0, log.current.scrollHeight); }, [messages]);
  if (!messages) return <Loading error={error} retry={load} />;
  return (
    <>
      <div className="chat" ref={log} role="log" tabIndex={0} aria-label={t('Messages')}><ol>
        {messages.map((m) => (
          <li key={m.id} data-testid="chat-message" className={m.fromStaff ? 'staff' : ''}>
            <strong>{m.author}</strong> <time dateTime={m.createdAt}>{time(m.createdAt)}</time><p>{m.body}</p>
          </li>
        ))}
      </ol></div>
      {!messages.length && <p>{t('No messages yet.')}</p>}
      {!live && <p role="status">{t('Reconnecting…')}</p>}
      <Form action="Send" submit={async (v, form) => { add([await api<ChatMessage>(path, 'POST', { body: v.body })]); form.reset(); }}>
        <Field label="Message" name="body" required maxLength={1000} autoComplete="off" />
      </Form>
    </>
  );
}
