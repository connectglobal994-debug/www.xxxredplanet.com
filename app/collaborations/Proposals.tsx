'use client';

import { useRef, useState, type FormEvent } from 'react';
import { kinds, statuses, safeSocialUrl, type Proposal } from '@/lib/collaborations';
import { CopyLink, Loading, Pages, ProfileCard, campaignSlug, categoryLabel, endpoint, label, useRemote, useWrite } from './client';
import styles from './hub.module.css';

export function ProposalForm({email,submitted}:{email?:string;submitted:()=>void}){
  const [kind,setKind]=useState('artist');
  const [publicProfile,setPublicProfile]=useState(false);
  const [display,setDisplay]=useState(''),[bio,setBio]=useState(''),[social,setSocial]=useState('');
  const [validation,setValidation]=useState('');
  const requestId=useRef({content:'',id:''});
  const {send,busy,error}=useWrite();
  async function propose(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const form=event.currentTarget;
    const fields=new FormData(form);
    const read=(name:string)=>String(fields.get(name)||'').trim();
    if(publicProfile&&social.trim()&&!safeSocialUrl(social.trim())){
      setValidation('Use a direct HTTPS profile link without tracking parameters, or leave it blank.');
      return;
    }
    setValidation('');
    const params=new URLSearchParams(window.location.search);
    const values={
      contact_name:read('contact_name'),organization:read('organization'),email:read('email'),inquiry_type:kind,
      subject:read('subject'),message:read('message'),list_publicly:publicProfile,marketing_opt_in:fields.has('marketing'),
      display_name:publicProfile?display.trim():'',bio:publicProfile?bio.trim():'',social_url:publicProfile?social.trim():'',
      source:campaignSlug(params.get('utm_source')||params.get('source')), campaign:campaignSlug(params.get('utm_campaign')),
    };
    const content=JSON.stringify(values);
    if(content!==requestId.current.content)requestId.current={content,id:crypto.randomUUID()};
    await send('POST',{...values,id:requestId.current.id},()=>{
      requestId.current={content:'',id:''};
      form.reset();setKind('artist');setDisplay('');setBio('');setSocial('');setPublicProfile(false);
      submitted();
    });
  }
  return <section id="inquiry">
    <h2>Pitch a collaboration</h2>
    <p>Tell Red Planet about your idea. Your proposal and contact details stay private to you and the review team.</p>
    <form className={styles.form} onSubmit={propose}>
      <fieldset disabled={busy} className={styles.panel}>
        <legend>01 · Your project</legend>
        <div className={styles.grid}>
          <label>Contact name<input name="contact_name" autoComplete="name" required minLength={2} maxLength={120}/></label>
          <label>Contact email<input name="email" autoComplete="email" type="email" defaultValue={email} required maxLength={254}/></label>
          <label>Organization (optional)<input name="organization" autoComplete="organization" maxLength={160}/></label>
          <label>Your role<select required value={kind} onChange={e=>setKind(e.target.value)}>
            {kinds.map(k=><option key={k} value={k}>{categoryLabel(k)}</option>)}
          </select></label>
        </div>
        <label>Project title<input required name="subject" minLength={3} maxLength={160} placeholder="A vocalist for my next single"/></label>
        <label>Your proposal<textarea name="message" required rows={5} minLength={20} maxLength={5000}
          placeholder="Describe the project, who you’d like to work with, your timeline and any budget."/>
          <small>20 to 5,000 characters. Leave out passwords, private audio and payment details. Campaign links record the source and campaign with your proposal.</small>
        </label>
      </fieldset>
      <fieldset className={styles.panel} disabled={busy}>
        <legend>02 · Optional permissions</legend>
        <label className={styles.check}>
          <input type="checkbox" checked={publicProfile} onChange={e=>setPublicProfile(e.target.checked)}/>
          <span>List me in the public directory after approval
            <small>Visitors can see your public profile, role and confirmed credits on published music.</small>
          </span>
        </label>
        {publicProfile&&<div className={styles.grid}>
          <div>
            <label>Public name<input value={display} onChange={e=>setDisplay(e.target.value)} required minLength={2} maxLength={80}/></label>
            <label>Short bio<textarea value={bio} onChange={e=>setBio(e.target.value)} rows={4} required minLength={15} maxLength={600}/>
              <small>15 to 600 characters. Keep private contact details out of your bio.</small></label>
            <label>Social profile (optional)<input type="url" maxLength={320} value={social} onChange={e=>setSocial(e.target.value)} placeholder="https://www.instagram.com/…"/>
              <small>Instagram, TikTok, YouTube, X, Facebook, LinkedIn, SoundCloud or Spotify.</small></label>
          </div>
          <div><small>PUBLIC PREVIEW</small>
            <ProfileCard profile={{display_name:display,bio,category:kind,social_url:social.trim()}}/>
          </div>
        </div>}
        <label className={styles.check}>
          <input type="checkbox" name="marketing"/>
          <span>Red Planet may promote my public profile on its social channels and contact me about campaigns
            <small>Your accounts and recordings stay under your control. Opting out in My proposals stops pending promotions.</small>
          </span>
        </label>
      </fieldset>
      <div className={styles.row}>
        <button type="submit" disabled={busy} className={styles.primary}>{busy?'Sending…':'Send private proposal →'}</button>
        <small>Free to pitch. Submitting music is a separate step.</small>
      </div>
      {(validation||error)&&<div role="alert" className={styles.error}>{validation||error}</div>}
    </form>
  </section>;
}

function Consent({item}:{item:Proposal}){
  return <div className={styles.row}>
    <small>{item.listed?'Public profile active':item.list_publicly?'Listing requested':'Private profile'}</small>
    <small>{item.marketing_opt_in?'Social promotion allowed':'No marketing consent'}</small>
  </div>;
}

function ApplicantActions({item,refresh}:{item:Proposal;refresh:()=>void}){
  const {send,error,busy}=useWrite();
  const labels={
    unlist:'Remove my listing request, hide my profile, revoke track credits and stop pending promotions',
    revoke_marketing:'Stop campaign contact and pending promotions for this proposal',
    withdraw:'Withdraw this proposal, remove its listing, revoke track credits and stop pending promotions',
  };
  function act(action:keyof typeof labels){
    if(window.confirm(labels[action]+'?'))void send('PATCH',{action,id:item.id,updated_at:item.updated_at},refresh);
  }
  return <>
    <div className={styles.row}>
      {item.listed&&<a href={'/collaborations?profile='+encodeURIComponent(item.id)+'#directory'} className={styles.link}>View my profile ↗</a>}
      {item.list_publicly&&<button disabled={busy} onClick={()=>act('unlist')}>{item.listed?'Remove profile':'Cancel listing request'}</button>}
      {item.marketing_opt_in&&<button disabled={busy} onClick={()=>act('revoke_marketing')}>Opt out of promotion</button>}
      <button disabled={busy} onClick={()=>act('withdraw')}>Withdraw proposal</button>
    </div>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
  </>;
}

function Discussion({item,review,refresh}:{item:Proposal;review:boolean;refresh:()=>void}){
  const {send,busy,error}=useWrite();
  const [answer,setAnswer]=useState('');
  return <>
    {item.discussion?.map(exchange=><div key={exchange.answered_at} className={styles.notice}>
      <strong>Red Planet</strong><p className={styles.description}>{exchange.question}</p>
      <strong>{review?'Applicant':'You'} · {exchange.answered_at.slice(0,10)}</strong>
      <p className={styles.description}>{exchange.answer}</p>
    </div>)}
    {!review&&item.reply&&<div className={styles.notice}><strong>Red Planet response</strong><p className={styles.description}>{item.reply}</p>
      {item.status==='awaiting_reply'&&<form onSubmit={event=>{
        event.preventDefault();
        if(answer.trim())void send('PATCH',{action:'answer',id:item.id,updated_at:item.updated_at,answer:answer.trim()},refresh);
      }}>
        <label>Private reply to the review team
          <textarea required rows={4} maxLength={1200} value={answer} disabled={busy} onChange={e=>setAnswer(e.target.value)}/>
          <small>Keep passwords, payment details and recording links out of this conversation.</small>
        </label>
        <button className={styles.primary} type="submit" disabled={busy||!answer.trim()}>{busy?'Sending…':'Send reply'}</button>
        {error&&<p className={styles.error} role="alert">{error}</p>}
      </form>}
    </div>}
  </>;
}

function Decision({item,refresh}:{item:Proposal;refresh:()=>void}){
  const {send,error,busy}=useWrite();
  const [status,setStatus]=useState(item.status);
  const [listed,setListed]=useState(item.listed);
  const canPublish=item.list_publicly&&status==='accepted';
  function review(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    if(item.listed&&!(listed&&canPublish)&&!window.confirm('Remove this public listing, revoke track credits and cancel pending promotions?'))return;
    if(!item.listed&&listed&&canPublish&&!window.confirm('Publish this profile in the public directory?'))return;
    void send('PATCH',{action:'review',id:item.id,status,updated_at:item.updated_at,
      listed:canPublish&&listed,staff_notes:String(data.get('staff_notes')||'').trim(),reply:String(data.get('reply')||'').trim()},refresh);
  }
  return <form onSubmit={review}>
    <fieldset disabled={busy}>
      <label>Status<select value={status} onChange={e=>{setStatus(e.target.value);if(e.target.value!=='accepted')setListed(false);}}>
        {statuses.filter(s=>s!=='withdrawn'&&(s!=='awaiting_reply'||(item.discussion?.length??0)<12)).map(s=><option key={s} value={s}>{label(s)}</option>)}
      </select></label>
      {item.list_publicly&&<label className={styles.check}>
        <input type="checkbox" disabled={!canPublish} checked={canPublish&&listed} onChange={e=>setListed(e.target.checked)}/>
        <span>Publish approved profile<small>Requires acceptance and permission from the applicant.</small></span>
      </label>}
      <div className={styles.grid}>
        <label>Internal staff notes<textarea name="staff_notes" defaultValue={item.staff_notes||''} rows={4} maxLength={2000}/></label>
        <label>Reply visible to applicant<textarea name="reply" required={status==='awaiting_reply'} defaultValue={item.reply||''} rows={4} maxLength={1200}/>
          <small>{(item.discussion?.length??0)>=12?'All 12 follow-ups used. Send a final decision here.':'Select Awaiting reply to ask a private question.'}</small>
        </label>
      </div>
      <button className={styles.primary} type="submit">{busy?'Saving…':'Save review'}</button>
      {error&&<p role="alert" className={styles.error}>{error}</p>}
    </fieldset>
  </form>;
}

export function ProposalList({items,refresh,review=false}:{items:Proposal[];refresh:()=>void;review?:boolean}){
  return <>
    <div className={styles.bar}><h2>{review?'Review desk':'My proposals'}</h2><button onClick={refresh}>Refresh</button></div>
    {!items.length&&<div className={styles.empty}>
      <h3>{review?'No proposals in this queue.':'No proposals yet.'}</h3>
      {!review&&<a href="#inquiry" className={styles.link}>Start a project →</a>}
    </div>}
    {items.map(item=><details className={styles.panel} key={item.id+item.updated_at}>
      <summary><span className={styles.pill}>{label(item.status)}</span> {item.subject}
        <small>{item.created_at.slice(0,10)} · {categoryLabel(item.inquiry_type)}{review?' · '+item.contact_name:''}</small>
      </summary>
      <p>{item.contact_name} {item.organization&&' · '+item.organization} · {item.email}</p>
      <p className={styles.description}>{item.message}</p>
      {review&&(item.source||item.campaign)&&<p>Referral · {[item.source,item.campaign].filter(Boolean).join(' / ')}</p>}
      <Consent item={item}/>
      {item.list_publicly&&item.display_name&&item.bio&&<ProfileCard profile={{display_name:item.display_name,bio:item.bio,social_url:item.social_url,category:item.inquiry_type}}/>}
      <Discussion item={item} review={review} refresh={refresh}/>
      {item.status!=='withdrawn'&&(review?<Decision item={item} refresh={refresh}/>:<ApplicantActions item={item} refresh={refresh}/>)}
    </details>)}
  </>;
}

function CampaignLink(){
  const [source,setSource]=useState('instagram'),[campaign,setCampaign]=useState('new_release');
  return <details className={styles.panel}>
    <summary>Create a campaign link</summary>
    <a className={styles.link} href="/growth/connections#campaigns">See campaign activity ↗</a>
    <p>Use this link in a bio or post to see which campaign brought in a proposal. Leave personal information out of the link.</p>
    <div className={styles.grid}>
      <label>Source<input maxLength={60} value={source} onChange={e=>setSource(e.target.value)}/></label>
      <label>Campaign<input maxLength={60} value={campaign} onChange={e=>setCampaign(e.target.value)}/></label>
    </div>
    {campaignSlug(source)&&campaignSlug(campaign)?
      <CopyLink caption="Copy campaign link" path={'/collaborations?utm_source='+source+'&utm_campaign='+campaign+'#inquiry'}/>:
      <small>Use letters, numbers, hyphens or underscores in both fields.</small>}
  </details>;
}

export function ReviewDesk(){
  const [page,setPage]=useState(0),[status,setStatus]=useState('');
  const result=useRemote<{proposals:Proposal[];hasMore:boolean}>(endpoint+'?view=review&page='+page+(status?'&status='+status:''));
  return <>
    <CampaignLink/>
    <label>Filter queue<select value={status} onChange={e=>{setStatus(e.target.value);setPage(0);}}>
      <option value="">All statuses</option>
      {statuses.map(s=><option key={s} value={s}>{label(s)}</option>)}
    </select></label>
    {result.data?<>
      <ProposalList items={result.data.proposals} refresh={result.refresh} review/>
      <Pages page={page} more={result.data.hasMore} change={setPage}/>
    </>:<Loading {...result}/>}
  </>;
}
