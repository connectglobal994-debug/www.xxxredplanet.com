import Link from 'next/link';
import {DEBLAQ_MODULES,WIN_MODULES,DAILY_FLOW,WIN_FLOW,missionTask,type MissionModule} from '@/lib/officeMission';
import type {OfficeTask} from '@/lib/officeWorkspace';
export default function OfficeMissionDeck({office,tasks,today,onPrepare}:{office:'win'|'deblaq';tasks:OfficeTask[];today:string;onPrepare:(item:MissionModule)=>void}){
  const modules=office==='win'?WIN_MODULES:DEBLAQ_MODULES;
  const flow=office==='win'?WIN_FLOW:DAILY_FLOW;
  return <section className="mt-7 space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-bold">Mission control</h2><p className="mt-1 text-sm text-neutral-400">Open an existing workspace or prepare an assignment for yourself.</p></div><span className="text-xs text-red-200">Account-scoped tasks · {today}</span></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{modules.map(module=>{
      const assigned=tasks.filter(task=>task.title===missionTask(office,module).title);
      const open=assigned.filter(item=>item.status!=='done').length,done=assigned.length-open;
      return <article key={module.title} className="flex flex-col rounded-xl border border-red-500/25 bg-gradient-to-br from-[#21141b] to-[#10131a] p-5 shadow-[0_0_20px_rgba(210,48,61,0.08)]">
        <div className="flex items-start justify-between gap-3"><h3 className="font-semibold text-white">{module.title}</h3>{assigned.length>0&&<span className="shrink-0 text-xs text-cyan-200">{open} open · {done} done</span>}</div>
        <p className="mt-3 flex-1 text-sm leading-6 text-neutral-300">{module.detail}</p>
        <div className="mt-4 flex flex-wrap gap-2"><Link href={module.href} className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold hover:border-cyan-300">{module.action}</Link><a href="#office-tasks" onClick={()=>onPrepare(module)} className="rounded-lg border border-red-500/35 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/10">Prepare task</a></div>
      </article>;
    })}</div>
    <div className="rounded-2xl border border-red-500/25 bg-[#17121a] p-5"><h3 className="font-semibold">{office==='deblaq'?'Daily execution flow · 9 hours':'Daily leadership flow · 9 stages'}</h3><p className="mt-1 text-xs text-neutral-400">Planning template, not tracked hours or an automatically assigned schedule.</p><div className="mt-4 grid grid-cols-3 gap-2 md:grid-cols-9">{flow.map((step,index)=><div key={step} className="rounded-lg border border-white/10 bg-black/25 p-3"><p className="text-xs text-red-200">{office==='deblaq'?'H':'Stage '}{index+1}</p><p className="mt-2 text-xs text-white">{step}</p></div>)}</div></div>
  </section>;
}
