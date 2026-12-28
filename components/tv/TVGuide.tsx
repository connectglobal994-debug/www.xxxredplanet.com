'use client';

import { useEffect, useState } from 'react';
import { PROPOSED_DAY, TV_DESKS, tvClock, tvHour } from '@/lib/tvGuide';

export default function TVGuide({ channels, onSelect }: {
  channels: { id: string; slug: string; videoUrl: string | null }[];
  onSelect: (id: string) => void;
}) {
  const [clock, setClock] = useState<ReturnType<typeof tvClock> | null>(null);

  useEffect(() => {
    let timer: number;
    function update() {
      const date = new Date();
      setClock(tvClock(date));
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 60_000 - (date.getTime() % 60_000));
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return (
    <aside id="schedule" aria-labelledby="schedule-title" className="min-w-0 scroll-mt-24 rounded-2xl border border-white/10 bg-[#101018] p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="schedule-title" className="text-lg font-semibold">Proposed schedule</h2>
        <span className="whitespace-nowrap font-mono text-xs text-[#ffb376]">{clock?.time ?? '—'} EAT</span>
      </div>
      <p className="mt-1 text-xs leading-5 text-neutral-400">Daily plan in Nairobi time. The highlighted slot follows the clock. Broadcasts require producer approval.</p>
      <ol className="mt-4 divide-y divide-white/10">
        {PROPOSED_DAY.map((slot, index) => {
          const current = index === clock?.index;
          const channel = channels.find(c => c.slug === slot.slug && c.videoUrl);
          return (
            <li key={slot.start} aria-current={current ? 'time' : undefined}
              className={`grid grid-cols-[auto_1fr] gap-x-3 px-2 py-3 ${current ? 'border-l-2 border-[#ff6948] bg-[#ed5024]/10' : ''}`}>
              <div className="font-mono text-[11px] tabular-nums text-neutral-300">
                {tvHour(slot.start)}–{tvHour(slot.end)}
                {current && <span className="mt-1 block font-sans text-xs text-[#ff997b]">This hour</span>}
                {index === clock?.next && <span className="mt-1 block font-sans text-xs text-neutral-400">Next slot</span>}
              </div>
              <div>
                <p className="text-sm font-semibold">{slot.title}</p>
                {TV_DESKS[slot.slug] !== slot.title && <p className="mt-0.5 text-xs text-neutral-400">{TV_DESKS[slot.slug]}</p>}
                {channel && <button type="button" className="mt-1 text-xs text-[#ffb376] underline underline-offset-4"
                  onClick={() => onSelect(channel.id)}>Open published channel</button>}
              </div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
