import { query } from '../db.ts';
import { can } from '../domain/permissions.ts';
import { events } from '../events.ts';
import { isOn } from '../flags.ts';
import type { User } from '../http.ts';

const COLUMNS = `m.id, m.customer_id AS "customerId", u.name AS author, m.sender_id <> m.customer_id AS "fromStaff", m.body, m.created_at AS "createdAt"`;

/** Oldest first. "after" lets a page fetch only what it missed. */
export const readChat = (customerId: number, after = 0) => query(`SELECT * FROM (SELECT ${COLUMNS} FROM chat_messages m JOIN users u ON u.id = m.sender_id
  WHERE m.customer_id = $1 AND m.id > $2 ORDER BY m.id DESC LIMIT 200) t ORDER BY id`, [customerId, after]);

export async function sendChat(customerId: number, sender: User, body: string) {
  const [message] = await query(`WITH m AS (INSERT INTO chat_messages (customer_id, sender_id, body) VALUES ($1, $2, $3) RETURNING *)
    SELECT ${COLUMNS} FROM m JOIN users u ON u.id = m.sender_id`, [customerId, sender.id, body]);
  const deliver = () => events.emit('live', { type: 'chat.message', message }, (user) => user.id === customerId || can(user.role, 'chat:answer'));
  if (isOn('chat_out_of_order')) setTimeout(deliver, Math.random() * 1500);
  else deliver();
  return message;
}
