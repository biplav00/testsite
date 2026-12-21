import { useEffect, useRef, useState } from 'react';

export type LiveEvent = { type: 'order.status'; orderId: number; status: string } | { type: 'chat.message'; message: ChatMessage };
export type ChatMessage = { id: number; customerId: number; author: string; fromStaff: boolean; body: string; createdAt: string };

/** Listens to live events while the page is open, and reconnects after a lost connection. onOpen runs on every connect. */
export function useLive(onEvent: (event: LiveEvent) => void, onOpen?: () => void) {
  const [live, setLive] = useState(false);
  const handlers = useRef({ onEvent, onOpen });
  handlers.current = { onEvent, onOpen };
  useEffect(() => {
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    const connect = () => {
      socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/ws`);
      socket.onmessage = (e) => {
        const event = JSON.parse(e.data);
        if (event.type === 'connected') { setLive(true); handlers.current.onOpen?.(); } else handlers.current.onEvent(event);
      };
      socket.onclose = () => {
        setLive(false);
        if (!closed) timer = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); socket.close(); };
  }, []);
  return live;
}
