'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CreditInbox } from '@/components/collaborations/CreditInbox';
import type { Profile, Proposal } from '@/lib/collaborations';
import { CopyLink, Loading, Pages, ProfileCard, PublicCredits, endpoint, useRemote, type Session } from './client';
import { ProposalForm, ProposalList, ReviewDesk } from './Proposals';
import styles from './hub.module.css';

const sections = {directory:'Directory',inquiry:'New proposal',mine:'My proposals',credits:'Track credits',review:'Review desk'};
type Section = keyof typeof sections;
const profileLink = (id:string)=>'/collaborations?profile='+encodeURIComponent(id)+'#directory';

function Directory({profileId}:{profileId:string}){
  const [input,setInput] = useState(''),[query,setQuery] = useState('');
  const [page,setPage] = useState(0);
  const params = new URLSearchParams({view:'directory'});
  if(profileId)params.set('id',profileId);
  else{params.set('page',String(page));if(query)params.set('q',query);}
  const result = useRemote<{profiles:Profile[];hasMore:boolean}>(endpoint+'?'+params);
  const profiles = result.data?.profiles.filter(p=>!profileId||p.id===profileId);
  return <section id="directory" aria-labelledby="directory-heading">
    <div className={styles.bar}><div>
      <h2 id="directory-heading">{profileId?'Collaborator profile':'Meet the collaborators'}</h2>
      {!profileId&&<p>Creators and teams who have chosen to share their work here.</p>}
    </div>
    {profileId?<a href="/collaborations#directory" className={styles.link}>← All collaborators</a>:
      <form className={styles.search} role="search" onSubmit={e=>{e.preventDefault();setPage(0);setQuery(input.trim());}}>
        <input type="search" maxLength={80} aria-label="Search the directory" value={input} placeholder="Search collaborators" onChange={e=>{setInput(e.target.value);if(!e.target.value){setQuery('');setPage(0);}}}/>
        <button type="submit">Search</button>
      </form>}
    </div>
    {!profiles?<Loading {...result}/>:profiles.length?
      <div className={styles.cards}>{profiles.map(profile=>
        <ProfileCard key={profile.id} profile={profile}>
          <div className={styles.row}>
            {profileId?<a href="#inquiry" className={styles.link}>Pitch to Red Planet →</a>:<a className={styles.link} href={profileLink(profile.id)}>View profile →</a>}
            <CopyLink path={profileLink(profile.id)}/>
          </div>
        </ProfileCard>)}</div>:
      <div className={styles.empty}>
        <h3>{profileId?'This profile is unavailable.':query?'No collaborators found.':'Open for proposals'}</h3>
        {query?<button onClick={()=>{setInput('');setQuery('');setPage(0);}}>Clear search</button>:<>
          <p>{profileId?'Only active listings can be shared.':'The first profiles will appear here after approval. Send your idea and choose whether to join the public directory.'}</p>
          <a className={styles.link} href="#inquiry">Send a proposal →</a>
        </>}
      </div>}
    {profileId&&profiles?.length===1&&<PublicCredits profile={profileId}/>}
    {result.data&&!profileId&&<Pages page={page} more={result.data.hasMore} change={setPage}/>}
  </section>;
}

function SignIn({refresh}:{refresh:()=>void}){
  return <section className={styles.panel}>
    <h2>Sign in to collaborate</h2>
    <p>Use your Red Planet account to pitch a project, follow a proposal or confirm a music credit. Use the new tab to sign in and return here.</p>
    <div className={styles.row}>
      <a className={styles.primary} href="/account" target="_blank" rel="noopener">Sign in or create account ↗</a>
      <button onClick={refresh}>Check sign-in</button>
    </div>
  </section>;
}

export default function CollaborationHub(){
  const [tab,setTab] = useState<Section>('directory');
  const [profileId,setProfileId] = useState('');
  const [notice,setNotice] = useState('');
  const [page,setPage] = useState(0);
  const session = useRemote<Session>('/api/account/session');
  const user = session.data?.authenticated ? session.data.user : null;
  const mine = useRemote<{proposals:Proposal[];hasMore:boolean;staff:boolean}>(user?endpoint+'?view=mine&page='+page:null,user?.id);
  const staff=mine.data?.staff;
  useEffect(()=>{
    function followHash(){
      const key=window.location.hash.slice(1);
      const known=Object.hasOwn(sections,key);
      setTab(known?key as Section:'directory');
      if(key!=='mine')setNotice('');
      setProfileId(new URLSearchParams(window.location.search).get('profile')||'');
      if(known)requestAnimationFrame(()=>document.getElementById('hub-nav')?.scrollIntoView());
    }
    followHash();
    window.addEventListener('hashchange',followHash);
    return ()=>window.removeEventListener('hashchange',followHash);
  },[]);
  const checkSignIn = session.refresh;
  useEffect(()=>{
    if(!session.data)return;
    // The account can change in another tab. Keep unsent drafts only for the same user.
    const controller=new AbortController();
    const check = async()=>{
      if(!user){checkSignIn();return;}
      try{
        const r=await fetch('/api/account/session',{cache:'no-store',signal:controller.signal});
        const next:Session=await r.json();
        if(!controller.signal.aborted&&r.ok&&(!next.authenticated||next.user?.id!==user.id)){
          setNotice('');setPage(0);checkSignIn();
        }
      }catch{ /* A connection outage should not erase a draft. */ }
    };
    window.addEventListener('focus',check);
    return ()=>{controller.abort();window.removeEventListener('focus',check);};
  },[session.data,checkSignIn,user]);
  function submitted(){
    setPage(0);mine.refresh();
    setNotice('Proposal received. Follow its progress here.');
    window.location.hash='mine';
  }
  return <main className={styles.root}>
    <div className={styles.inner}>
      <div className={styles.top}><span>RED PLANET <b>/</b> COLLABORATIONS</span>
        <div className={styles.row}><Link href="/music/submit">Music Studio ↗</Link><Link href="/account">Account ↗</Link></div>
      </div>
      <header className={styles.hero}>
        <span className={styles.eyebrow}>Artist &amp; partner network</span>
        <h1>Make music<br/><em>together.</em></h1>
        <p>Find a producer, pitch a feature or plan a release campaign with Red Planet.</p>
        <div className={styles.row}>
          <a className={styles.primary} href="#inquiry">Pitch a project ↘</a>
          <a className={styles.secondary} href="#directory">Browse directory</a>
        </div>
      </header>
      <nav id="hub-nav" aria-label="Collaboration sections" className={styles.nav}>
        {(Object.keys(sections) as Section[]).map(key=>key==='review'&&!staff&&tab!=='review'?null:
          <a key={key} aria-current={key===tab?'location':undefined} href={'#'+key}>{sections[key]}</a>)}
      </nav>
      {tab==='directory'&&<Directory key={profileId} profileId={profileId}/>}
      {tab!=='directory'&&!session.data&&<Loading {...session}/>}
      {tab!=='directory'&&session.data&&!user&&<SignIn refresh={session.refresh}/>}
      {user&&<div key={user.id}>
        <div hidden={tab!=='inquiry'}><ProposalForm email={user.email} submitted={submitted}/></div>
        {tab==='credits'&&<div id="credits"><CreditInbox/></div>}
        {tab==='mine'&&<section id="mine">
          {notice&&<div className={styles.notice} role="status">{notice} <button onClick={()=>setNotice('')}>Dismiss</button></div>}
          {!mine.data?<Loading {...mine}/>:<>
            <ProposalList items={mine.data.proposals} refresh={mine.refresh}/>
            <Pages page={page} more={mine.data.hasMore} change={setPage}/>
          </>}
        </section>}
        {tab==='review'&&<section id="review">
          {!mine.data?<Loading {...mine}/>:staff?<ReviewDesk/>:<p role="alert">Only authorized team members can review proposals.</p>}
        </section>}
      </div>}
      <aside className={styles.strip}><div><h3>Already working on a release?</h3>
        <p>Use Music Studio to submit your masters and manage contributor credits.</p></div>
        <Link className={styles.secondary} href="/music/submit">Go to Studio ↗</Link>
      </aside>
    </div>
  </main>;
}
