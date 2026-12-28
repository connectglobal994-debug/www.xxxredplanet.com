import Link from 'next/link';
import {PACKS,packs} from '@/lib/studioOrder';

export default function StudioPricing(){
  return <section id="studio-prices" className="scroll-mt-24 my-8 rounded-3xl border border-red-400/20 bg-gradient-to-br from-[#340e18] via-[#160e14] to-[#09090c] p-5 sm:p-7">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">Music Studio</h2>
    <span className="text-xs font-medium uppercase tracking-widest text-rose-200">One-time submission · USD</span></div>
    <div className="my-5 grid gap-3 sm:grid-cols-3">{packs.map(k=><Link key={k} href={'/music/submit#'+k}
      className={'rounded-2xl border p-4 transition hover:border-rose-300 '+(k==='album'?'border-red-400/60 bg-red-600/10':'border-white/10 bg-black/20')}>
      <span className="block text-sm font-semibold">{PACKS[k].label}</span>
      <span className="my-1 block text-3xl font-extrabold">${PACKS[k].cents/100}</span>
      <span className="text-xs text-neutral-300">{PACKS[k].detail}</span></Link>)}</div>
    <p className="text-sm leading-relaxed text-neutral-300">Drafts are free. Submission fees are separate from membership and optional written feedback. All releases need editorial approval. These are preview prices. No real charges are enabled.</p>
  </section>;
}
