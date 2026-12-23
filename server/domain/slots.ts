// Delivery windows are set in the shop's own time zone, which changes its UTC offset twice a year.
export const SHOP_ZONE = 'Europe/London';
export const SLOT_CAPACITY = 3;
const HOURS = [8, 10, 12, 14, 16, 18];
const CUTOFF_HOUR = 18;
const DAYS = 7;

export type Slot = { start: string; end: string };
const iso = (instant: Temporal.Instant) => new Date(instant.epochMilliseconds).toISOString();

/** Two-hour windows, Monday to Saturday, from tomorrow (or the day after, from 18:00 shop time) for a week. */
export function deliverySlots(nowMs: number, dstBug = false): Slot[] {
  const now = Temporal.Instant.fromEpochMilliseconds(nowMs).toZonedDateTimeISO(SHOP_ZONE);
  const firstDay = now.toPlainDate().add({ days: now.hour < CUTOFF_HOUR ? 1 : 2 });
  const at = (day: Temporal.PlainDate, hour: number) => day.toZonedDateTime({ timeZone: SHOP_ZONE, plainTime: new Temporal.PlainTime(hour) }).toInstant();
  const slots: Slot[] = [];
  for (let d = 0; d < DAYS; d++) {
    const day = firstDay.add({ days: d });
    if (day.dayOfWeek === 7) continue;
    for (const hour of HOURS) {
      // The defect counts days as 24 hours from the first one, which is wrong across a clock change.
      const start = dstBug ? at(firstDay, HOURS[0]).add({ hours: d * 24 + hour - HOURS[0] }) : at(day, hour);
      slots.push({ start: iso(start), end: iso(start.add({ hours: 2 })) });
    }
  }
  return slots;
}
