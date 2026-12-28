import { z } from 'zod';

/** A night shift ends at 07:00 hotel-local time on the handover morning. */
const SHIFT_END_MINUTES = 7 * 60;

const isRealDate = (d: string) => {
  const parsed = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(d);
};

export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
  .refine(isRealDate, 'not a real calendar date');

const timestamp = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/, 'expected ISO 8601 with offset')
  .refine((t) => isRealDate(t.slice(0, 10)) && !Number.isNaN(Date.parse(t)), 'invalid timestamp');

const optionalText = z.string().max(500).nullish();

const eventSchema = z.object({
  id: z.string().min(1).max(100),
  timestamp,
  type: optionalText,
  room: optionalText,
  guest: optionalText,
  description: z.string().max(4000),
  status: optionalText,
});

export const requestSchema = z.object({
  hotel: z.object({
    id: z.string().min(1).max(100),
    name: z.string().max(200),
    timezone: z.string().regex(/^[+-](0\d|1[0-4]):[0-5]\d$/, 'expected an offset like +08:00'),
  }),
  events: z.array(eventSchema).max(500),
  proseText: z.string().max(50_000),
  morningDate: dateString,
});

export type HandoverRequest = z.infer<typeof requestSchema>;
export type HotelEvent = z.infer<typeof eventSchema>;

/** One piece of evidence: a structured event or a verbatim excerpt of the prose log. */
export interface Source {
  id: string;
  kind: 'event' | 'prose';
  text: string;
  /** Morning on which the shift containing this entry ended; null if the log does not say. */
  shift: string | null;
  timestamp: string | null;
  type: string | null;
  room: string | null;
  guest: string | null;
  status: string | null;
}

const offsetMinutes = (tz: string) =>
  (tz.startsWith('-') ? -1 : 1) * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(4, 6)));

/** The handover morning an instant belongs to, in the hotel's timezone. */
export function shiftOf(ts: string, tz: string): string {
  const local = new Date(Date.parse(ts) + offsetMinutes(tz) * 60_000);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes() + local.getUTCSeconds() / 60;
  if (minutes > SHIFT_END_MINUTES) local.setUTCDate(local.getUTCDate() + 1);
  return local.toISOString().slice(0, 10);
}

/** Turns events into sources, dropping everything after the requested shift ends. */
export function normalizeEvents(req: HandoverRequest) {
  const warnings: string[] = [];
  const excluded: string[] = [];
  const seen = new Set<string>();
  const sources: Source[] = [];

  for (const e of [...req.events].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))) {
    let id = e.id;
    for (let n = 2; seen.has(id); n++) id = `${e.id}#${n}`;
    if (id !== e.id) warnings.push(`Duplicate event ID ${e.id}; the later entry is referenced as ${id}.`);
    seen.add(id);

    const shift = shiftOf(e.timestamp, req.hotel.timezone);
    if (shift > req.morningDate) {
      excluded.push(id);
      continue;
    }
    if (!e.description.trim()) warnings.push(`Event ${id} has no description; check the original record.`);
    sources.push({
      id,
      kind: 'event',
      text: e.description.trim() || '(no description recorded)',
      shift,
      timestamp: e.timestamp,
      type: e.type ?? null,
      room: e.room ?? null,
      guest: e.guest ?? null,
      status: e.status ?? null,
    });
  }
  return { sources, excluded, warnings };
}
