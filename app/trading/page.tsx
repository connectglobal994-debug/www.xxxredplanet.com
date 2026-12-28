import Link from 'next/link';
import TradingWorkbench from '@/components/TradingWorkbench';
import TradingAccounts from '@/components/TradingAccounts';

export const dynamic = 'force-dynamic';

export default function TradingPage() {
  return <main className="mx-auto w-full max-w-7xl flex-1 space-y-8 px-4 pb-32 pt-8 sm:px-6 sm:pt-12">
    <header className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-cyan-200">Red Planet / Research</p>
        <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-neutral-300">Demo only · Orders disabled</span>
      </div>
      <h1 className="text-4xl font-black tracking-tight sm:text-5xl">Trading Center</h1>
      <p className="max-w-2xl text-sm leading-6 text-neutral-300">Track your Python bot’s backtests, compare demo accounts and practise risk planning without placing an order.</p>
      <nav aria-label="Trading tools" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-cyan-200">
        <a href="#accounts">My accounts</a><a href="#demo-workbench">Risk calculator</a>
        <a href="#paper-scenario">Paper trade lab</a><a href="#access">Bot access</a>
      </nav>
    </header>
    <TradingAccounts/>
    <TradingWorkbench/>
    <section id="access" className="scroll-mt-24 rounded-3xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
      <h2 className="text-xl font-semibold">Bot access</h2>
      <div className="mt-4 grid gap-6 text-sm leading-6 text-neutral-300 md:grid-cols-3">
        <div><h3 className="font-semibold text-white">Research · Available</h3>
          Sign in with your <Link className="text-cyan-200 underline" href="/account">Red Planet account</Link> to keep reports private. Demo accounts are separate from broker accounts.</div>
        <div><h3 className="font-semibold text-white">Hosted bot · Closed</h3>
          Paid access is in development. No plan is for sale. A website membership does not unlock the bot or authorize trades.</div>
        <div><h3 className="font-semibold text-white">Broker access · Locked</h3>
          Future connections require separate broker approval. Never enter a broker password, MT5 login or recovery code on this page.</div>
      </div>
    </section>
  </main>;
}
