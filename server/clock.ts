import { query } from './db.ts';

// The app's own time, which the Lab can move forward. SQL uses app_now(), which reads the same offset.
let offsetSeconds = 0;
export const nowMs = () => Date.now() + offsetSeconds * 1000;
export const readClock = () => ({ now: new Date(nowMs()).toISOString(), offsetSeconds });

export async function setClock(seconds: number) {
  await query('UPDATE clock SET offset_seconds = $1', [seconds]);
  offsetSeconds = seconds;
}

export async function loadClock() {
  [{ offset_seconds: offsetSeconds }] = await query('SELECT offset_seconds FROM clock');
}
