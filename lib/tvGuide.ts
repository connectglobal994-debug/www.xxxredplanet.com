// Public editorial proposal. This module has no database rows or media URLs.
// Only a published channel with the exact slug can link to the player.
export const TV_TIME_ZONE = 'Africa/Nairobi';
export const TV_DESKS = {
  'rnn-news': 'RNN News Network',
  'rnn-space': 'RNN Space & Science',
  'win-syndicate': 'WIN Music & Culture',
  'rnn-live': 'RNN Live Studio',
} as const;

type Slot = { start: number; end: number; slug: keyof typeof TV_DESKS; title: string };
export const PROPOSED_DAY: readonly Slot[] = [
  { start: 0, end: 6, slug: 'rnn-news', title: 'Overnight highlights' },
  { start: 6, end: 9, slug: 'rnn-news', title: 'RNN Morning News' },
  { start: 9, end: 12, slug: 'rnn-space', title: 'Space & Science' },
  { start: 12, end: 14, slug: 'rnn-news', title: 'Midday News' },
  { start: 14, end: 17, slug: 'win-syndicate', title: 'WIN Music & Culture' },
  { start: 17, end: 20, slug: 'rnn-live', title: 'RNN Live Studio' },
  { start: 20, end: 24, slug: 'rnn-news', title: 'Evening News' },
];

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: TV_TIME_ZONE, hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});
const fullDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: TV_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short',
});

export function tvClock(date: Date) {
  const time = clock.format(date);
  const hour = Number(time.slice(0, 2));
  const index = PROPOSED_DAY.findIndex(slot => hour >= slot.start && hour < slot.end);
  return { time, index, next: (index + 1) % PROPOSED_DAY.length };
}

export function tvDate(timestamp: string | null): string | null {
  if (!timestamp) return null;
  const ms = Date.parse(timestamp);
  return Number.isFinite(ms) ? fullDate.format(ms) + ' EAT' : null;
}

export function tvHour(hour: number) {
  return String(hour % 24).padStart(2, '0') + ':00';
}
