/* Contests, contest details, proctoring, leaderboards, submissions, and Arena bridge (window.CTX + window.CT). */
(()=>{
const LAB={tab:'Tab switch',blur:'Window blur',paste:'Paste attempt',fs:'Fullscreen exit',rightclick:'Right click'};
let CID='cie3-ak',ST=null,ERR=null,LST=null,LB=null,SUBS=null,tab='ov',showAct=false,TI=null,loaded='',deadline=0;
let C_TAB='all',C_Q='',C_STATUS='all',C_SORT='newest';
let S_SRC='all',S_VER='all',S_LANG='all',S_PAGE=1,S_SIZE=25;

const esc=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const DK=()=>{try{return'lmsDrafts:'+JSON.parse(localStorage.getItem('lmsUser')).email}catch(e){return'lmsDrafts:'}};
const getD=()=>{try{return JSON.parse(localStorage.getItem(DK()))||{}}catch(e){return{}}};
const setD=(k,v)=>{const d=getD();d[k]=v;try{localStorage.setItem(DK(),JSON.stringify(d))}catch(e){}};
const fmt=ms=>{const s=Math.floor(Math.max(0,ms)/1000);return[s/3600|0,(s%3600)/60|0,s%60].map(x=>String(x).padStart(2,'0')).join(':')};
const CODING_MS=120*60*1000;
function syncDeadline(cid,st){
  if(!st||!st.attempt||st.attempt.status!=='live'){deadline=0;return}
  const srvEnd=Date.now()+st.attempt.timeLeftMs;
  const schSt=st.contest&&st.contest.scheduleState;
  const hardEnd=(schSt&&schSt.enforced&&Number.isFinite(schSt.endsAtMs))?Math.min(srvEnd,schSt.endsAtMs):srvEnd;
  if(window.Quiz&&Quiz.isDone(cid,st.attempt.startedAt)){
    let ce=getD()['codingEnd_'+cid];
    if(!ce||typeof ce!=='number'||ce>hardEnd){ce=hardEnd;setD('codingEnd_'+cid,ce)}
    deadline=Math.min(ce,hardEnd);
  }else{deadline=hardEnd}
}
const when=ms=>new Date(ms).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).toLowerCase();
const inArena=()=>!!(ST&&ST.attempt&&ST.attempt.status==='live'&&/\/arena$/.test(location.hash));
const SEB_OFFICIAL_URL='https://safeexambrowser.org/download_en.html';
const sebClientHint=()=>/\bSEB\b/i.test(navigator.userAgent||'')||!!window.SafeExamBrowser||!!(window.SEB_HEALTH&&window.SEB_HEALTH.sebHeaderDetected);
const isSeb=()=>!!(ST&&ST.contest&&ST.contest.seb&&ST.contest.seb.verified)||(!!(window.SEB_HEALTH&&window.SEB_HEALTH.sebHeaderDetected));
const needsBrowserFs=()=>{
  if(ST&&ST.contest&&ST.contest.seb&&ST.contest.seb.verified)return false;
  if(isSeb())return false;
  const p=String((ST&&ST.contest&&ST.contest.info&&ST.contest.info.proctoring)||'BASIC').toUpperCase();
  return p!=='NONE'&&p!=='OFF';
};
window.SEB_REQ=true;
window.SEB_HEALTH={sebRequired:true,sebHeaderDetected:false,sebVersion:null,officialDownloadUrl:SEB_OFFICIAL_URL};
api('GET','/health').then(r=>{
  if(r.ok&&r.data){
    window.SEB_HEALTH=r.data;
    window.SEB_REQ=true;
    render();
  }
});

function sebModal(id,sebInfo,kind='contest'){
  const cleanId=id?(kind==='quiz'?'?quiz=':'?contest=')+encodeURIComponent(id):'';
  const cfgPath='/api/seb-config'+cleanId;
  const sebProto=(location.protocol==='https:'?'sebs://':'seb://')+location.host+cfgPath;
  const officialUrl=(sebInfo&&sebInfo.officialDownloadUrl)||(window.SEB_HEALTH&&window.SEB_HEALTH.officialDownloadUrl)||SEB_OFFICIAL_URL;
  const reason=(sebInfo&&sebInfo.reason)||'Mandatory Safe Exam Browser enforcement is active across all SEE, CIE, coding, and MCQ examinations. Standard browsers are blocked.';
  const perm=(sebInfo&&Array.isArray(sebInfo.permittedVersions)&&sebInfo.permittedVersions.length)?sebInfo.permittedVersions.join(', '):'Any official SEB 3.x+';
  const bekNote=(sebInfo&&sebInfo.requireBek)?'<div><b>Key policy:</b> Config Key + Browser Exam Key (BEK) verification enforced server-side.</div>':'';
  const m=document.createElement('div');m.className='mdl2';
  m.onclick=e=>{if(e.target===m)m.remove()};
  m.innerHTML=`<div class="mdl2c" style="width:min(520px,94vw)"><div class="a2mh"><b>${ico('lock',16)} Safe Exam Browser Required</b><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div><p class="mut" style="margin:10px 0 12px;line-height:1.55">${esc(reason)}</p><div class="seb-box" style="margin-bottom:14px"><div><b>Policy:</b> Mandatory across all LMS examinations</div><div><b>Permitted SEB versions:</b> ${esc(perm)}</div>${bekNote}</div><div style="display:flex;flex-direction:column;gap:10px"><a class="btn" style="text-decoration:none;text-align:center;line-height:40px" href="${sebProto}">Launch in Safe Exam Browser</a><a class="btn2" style="text-decoration:none;text-align:center;line-height:38px" href="${cfgPath}" download>Download Exam Config (.seb)</a><a class="btn2" style="text-decoration:none;text-align:center;line-height:38px" href="${esc(officialUrl)}" target="_blank" rel="noopener noreferrer">Download Safe Exam Browser (safeexambrowser.org)</a></div><p class="mut" style="margin-top:12px;font-size:12px;line-height:1.55">1. Install Safe Exam Browser from <a href="${esc(officialUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--acc)">safeexambrowser.org</a>.<br>2. Click <b>Launch in Safe Exam Browser</b> above, or open the downloaded <code>.seb</code> file.<br>3. If your network briefly disconnects during the exam, keep SEB open and retry — your verified session persists.</p></div>`;
  document.body.appendChild(m);
}

function toast(m){let t=document.getElementById('toast');if(!t){t=document.createElement('div');t.id='toast';t.className='toast';document.body.appendChild(t)}t.textContent=m;t.style.opacity=1;clearTimeout(t._t);t._t=setTimeout(()=>t.style.opacity=0,2600)}

const CTX=window.CTX={
  esc,getD,setD,when,toast,
  get ST(){return ST},
  get CP(){return'/contests/'+CID},
  tickNow(){const e=document.getElementById('tm');if(e&&deadline)e.textContent=fmt(deadline-Date.now())},
  load
};

async function verifySebSession(id=CID,quiet=false,kind='contest'){
  let payload={pageUrl:location.href.split('#')[0]};
  if(window.ensureSebJsKeys){
    const proof=await window.ensureSebJsKeys({force:true,timeoutMs:1200});
    if(proof){
      payload={configKeyHash:proof.ck||'',browserExamKeyHash:proof.bek||'',pageUrl:proof.url||payload.pageUrl};
    }
  }
  const ep=kind==='quiz'?`/quizzes/${encodeURIComponent(id)}/seb-verify`:`/contests/${encodeURIComponent(id)}/seb-verify`;
  const r=await api('POST',ep,payload);
  if(r.ok&&r.data&&r.data.seb){
    if(kind!=='quiz'&&ST&&ST.contest&&ST.contest.id===id)ST.contest.seb=r.data.seb;
    if(!quiet)toast('Safe Exam Browser session verified');
    return true;
  }
  if(!quiet){toast((r.data&&r.data.error)||'SEB verification failed')}
  return false;
}

async function load(cid=CID){
  CID=cid;
  const r=await api('GET','/contests/'+CID);
  if(r.ok){
    ST=r.data;ERR=null;syncDeadline(CID,ST);
    const sb=ST&&ST.contest&&ST.contest.seb;
    if(sb&&sb.required&&!sb.verified&&window.SafeExamBrowser){
      const ok=await verifySebSession(CID,true);
      if(ok){const r2=await api('GET','/contests/'+CID);if(r2.ok){ST=r2.data;syncDeadline(CID,ST)}}
    }
  }
  else ERR=r.data.error||'Could not load the contest';
  render();
}
async function loadList(){const r=await api('GET','/contests');if(r.ok){LST=r.data.contests;ERR=null}else ERR=r.data.error;render()}
async function loadLB(cid=CID){CID=cid;const r=await api('GET',`/contests/${CID}/leaderboard`);if(r.ok){LB=r.data.rows;ERR=null}else ERR=r.data.error;render()}
async function loadSubs(){const r=await api('GET','/submissions');if(r.ok){SUBS=r.data;ERR=null}else ERR=r.data.error;render()}

const CT=window.CT={toast,isSeb,sebModal,verifySebSession,
  clear(){ST=LST=LB=SUBS=null;ERR=null;loaded='';clearInterval(TI);window.resetSebJsKeys&&window.resetSebJsKeys();window.Quiz&&Quiz.clearAll?Quiz.clearAll():(window.Quiz&&Quiz.forget&&Quiz.forget());window.Arena&&Arena.forget&&Arena.forget()},
  retry(){ERR=null;loaded='';render()},
  setFilter(k,v){if(k==='tab')C_TAB=v;else if(k==='q')C_Q=v;else if(k==='status')C_STATUS=v;else if(k==='sort')C_SORT=v;render();if(k==='q'){const i=document.getElementById('cq');if(i){i.focus();i.setSelectionRange(v.length,v.length)}}},
  setSubFilter(k,v){if(k==='src')S_SRC=v;else if(k==='ver')S_VER=v;else if(k==='lang')S_LANG=v;S_PAGE=1;render()},
  setSubPage(p){S_PAGE=Math.max(1,p);render()},
  setSubSize(sz){S_SIZE=Math.max(10,+sz||25);S_PAGE=1;render()},
  async enter(cid=CID){
    CID=cid;
    if((!ST||ST.contest.id!==cid)&&window.SafeExamBrowser){await verifySebSession(cid,true)}
    const sb=ST&&ST.contest&&ST.contest.id===cid&&ST.contest.seb;
    if(sb&&sb.required&&!sb.verified&&window.SafeExamBrowser){
      const verified=await verifySebSession(cid,true);
      if(!verified){sebModal(cid,{...sb,reason:(ST.contest.seb&&ST.contest.seb.reason)||'SEB verification failed. Open the latest .seb config file.'});return}
    }
    const clientVerified=!(sb&&sb.required&&!sb.verified)&&!(window.SEB_REQ&&!isSeb());
    if(clientVerified&&needsBrowserFs()){const d=document.documentElement,req=d.requestFullscreen||d.webkitRequestFullscreen;try{req&&Promise.resolve(req.call(d)).catch(()=>{})}catch(e){}}
    const r=await api('POST',`/contests/${CID}/enter`,{});
    if(!r.ok){
      const msg=(r.data&&r.data.error)||'Could not start the contest';
      toast(msg);
      try{document.fullscreenElement&&document.exitFullscreen()}catch(e){}
      if(r.status===403&&/safe exam browser|seb|config key|browser exam key/i.test(msg)){
        sebModal(CID,{required:true,verified:false,reason:msg,requireBek:sb&&sb.requireBek,permittedVersions:sb&&sb.permittedVersions});
      }
      return;
    }
    ST=r.data;ERR=null;syncDeadline(CID,ST);
    window.Quiz&&Quiz.forget&&Quiz.forget();
    window.Arena&&Arena.forget&&Arena.forget();
    loaded=`contest/${CID}/arena`;
    location.hash=`contest/${CID}/arena`;
  },
  async finish(auto){
    const r=await api('POST',`/contests/${CID}/finish`,{});
    try{document.fullscreenElement&&document.exitFullscreen()}catch(e){}
    if(r.ok)ST=r.data;
    window.Quiz&&Quiz.forget&&Quiz.forget();
    window.Arena&&Arena.forget&&Arena.forget();
    loaded=`contest/${CID}`;
    location.hash=`contest/${CID}`;
    render();
  },
  async reset(){
    const r=await api('POST',`/contests/${CID}/reset`,{});
    if(r.ok){ST=r.data;tab='ov';window.Quiz&&Quiz.clearContest&&Quiz.clearContest(CID);window.Quiz&&Quiz.forget&&Quiz.forget();window.Arena&&Arena.forget&&Arena.forget();toast('Attempt reset');render()}
    else toast(r.data.error);
  },
  tab(x){tab=x;render()},
  act(){showAct=!showAct;render()},
  fsBack(){const d=document.documentElement,req=d.requestFullscreen||d.webkitRequestFullscreen;try{req&&Promise.resolve(req.call(d)).catch(()=>{})}catch(e){}const o=document.getElementById('fso');if(o)o.style.display='none'},
  async viewSub(id){
    const r=await api('GET','/submissions/'+id);
    if(!r.ok)return toast(r.data.error);
    const m=document.createElement('div');m.className='mdl2';
    m.onclick=e=>{if(e.target===m)m.remove()};
    m.innerHTML=`<div class="mdl2c" style="width:min(780px,94vw)"><div class="a2mh"><b>${esc(r.data.verdict)} · ${r.data.passed}/${r.data.total} tests · ${esc(r.data.language)}</b><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div><pre class="pre" style="max-height:62vh;overflow:auto">${esc(r.data.code)}</pre></div>`;
    document.body.appendChild(m);
  }
};

/* proctoring */
const pct=c=>Math.max(0,100-c.tab*5-c.blur*2-c.paste*5-c.fs*5);
function ev(t){
  if(!inArena()||!ST)return;
  const k=ST.integrity.counts;if(t in k)k[t]++;
  ST.integrity.pct=pct(k);
  ST.events.unshift({label:LAB[t]||t,note:'—',at:Date.now(),type:t});
  window.Arena&&Arena.touch&&Arena.touch();
  api('POST',`/contests/${CID}/events`,{type:t});
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)ev('tab')});
addEventListener('blur',()=>setTimeout(()=>{if(!document.hidden)ev('blur')},100));
document.addEventListener('fullscreenchange',()=>{if(inArena()&&needsBrowserFs()&&!document.fullscreenElement){ev('fs');const o=document.getElementById('fso');if(o)o.style.display='flex'}});
['paste','copy','cut'].forEach(k=>document.addEventListener(k,e=>{if(inArena()){e.preventDefault();if(k==='paste')ev('paste');toast('Copy / paste is disabled in this contest')}},true));
document.addEventListener('contextmenu',e=>{if(inArena()){e.preventDefault();ev('rightclick');toast('Right click is disabled')}});

/* helpers */
const loading=()=>ERR?`<div class="card" style="margin:40px auto;max-width:520px;text-align:center"><b style="color:var(--err)">${esc(ERR)}</b><p class="mut" style="margin:12px 0 16px">Make sure the server is running.</p><button class="btn2" style="width:auto;padding:9px 20px" onclick="CT.retry()">Retry</button></div>`:'<div class="card mut" style="margin:40px auto;max-width:520px;text-align:center">Loading…</div>';
const sec=t=>`<div class="card"><h3 style="margin-bottom:14px">${t[0]}</h3>${t[1]}</div>`;
const chipFor=s=>s==='ended'?'Ended':s==='archived'?'Archived':s==='upcoming'?'Upcoming':'Live';
const dur=ms=>{const m=Math.round(ms/60000);return m>=60?Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':''):m+'m'};
const durLong=ms=>{const m=Math.round(ms/60000);const h=Math.floor(m/60),r=m%60;return(h?h+(h===1?' hour':' hours'):'')+(h&&r?' ':'')+(r?r+' mins':'')};
const parseDate=(dStr)=>{const s=String(dStr||'').trim(),m=/^(\d{1,2}\s+[A-Za-z]{3}\s+\d{4})(?:,\s*(\d{1,2}:\d{2}\s*(?:am|pm)))?/i.exec(s);if(m){const t=Date.parse(m[1]+(m[2]?' '+m[2]:''));if(!isNaN(t))return t}const t=Date.parse(s.replace(/,.*$/,''));return isNaN(t)?0:t};

P.contests=()=>{
  const isAdm=(typeof ROLE==='function'&&ROLE()==='admin');
  const H=`<div class="row" style="align-items:flex-start;flex-wrap:wrap;gap:12px"><div><h1 class="ph">Contests</h1><p class="ps">Compete in coding contests in real-time with leaderboards</p></div>${isAdm?`<button class="btn2" style="width:auto;padding:8px 16px" onclick="APP.openAdminSeb()">${ico('shield',15)} SEB Policy &amp; Audit Logs</button>`:''}</div>`;
  if(!LST)return H+loading();
  const orderMap={'see3-lv-jan2027':5,'cie3-lv':4,'cie2':3,'cie1':2,'dummy':1};
  let list=LST.filter(c=>{
    const st=c.status;
    if(C_TAB==='live'&&st!=='live')return false;
    if(C_TAB==='upcoming'&&st!=='upcoming'&&!((c.id.startsWith('cie3')||c.id.startsWith('see3'))&&st==='live'))return false;
    if(C_TAB==='past'&&(st==='live'||st==='upcoming'))return false;
    if(C_STATUS!=='all'&&st!==C_STATUS)return false;
    if(C_Q){const ql=C_Q.toLowerCase();const d=(c.info&&c.info.description)||'';if(!c.title.toLowerCase().includes(ql)&&!d.toLowerCase().includes(ql))return false}
    return true;
  });
  if(C_SORT==='newest')list.sort((a,b)=>(parseDate(b.info&&b.info.dateLabel)-parseDate(a.info&&a.info.dateLabel))||((orderMap[b.id]||0)-(orderMap[a.id]||0)));
  else if(C_SORT==='oldest')list.sort((a,b)=>(parseDate(a.info&&a.info.dateLabel)-parseDate(b.info&&b.info.dateLabel))||((orderMap[a.id]||0)-(orderMap[b.id]||0)));
  else if(C_SORT==='part')list.sort((a,b)=>b.participants-a.participants);

  return`${H}<div class="tabs2">${[['all','All'],['live','Live now'],['upcoming','Upcoming'],['past','Past']].map(x=>`<span class="${C_TAB===x[0]?'on':''}" onclick="CT.setFilter('tab','${x[0]}')">${x[1]}</span>`).join('')}</div>
<div class="row" style="margin-bottom:12px"><div class="sbx" style="width:448px">${ico('search',16)}<input id="cq" class="sinp" value="${esc(C_Q)}" placeholder="Search contests..." oninput="CT.setFilter('q',this.value)"></div><div class="rsel"><span class="mut14">${list.length} result${list.length===1?'':'s'}</span><select class="sel" style="width:165px" onchange="CT.setFilter('sort',this.value)"><option value="newest" ${C_SORT==='newest'?'selected':''}>Newest First</option><option value="oldest" ${C_SORT==='oldest'?'selected':''}>Oldest First</option><option value="part" ${C_SORT==='part'?'selected':''}>Most Participants</option></select></div></div>
<div class="frow">${ico('sliders',16)}<select class="sel" style="width:120px" onchange="CT.setFilter('status',this.value)"><option value="all" ${C_STATUS==='all'?'selected':''}>Status: All</option><option value="live" ${C_STATUS==='live'?'selected':''}>Live</option><option value="upcoming" ${C_STATUS==='upcoming'?'selected':''}>Upcoming</option><option value="ended" ${C_STATUS==='ended'?'selected':''}>Ended</option><option value="archived" ${C_STATUS==='archived'?'selected':''}>Archived</option></select>${SEL('Type')}${SEL('Access')}${SEL('My Contests')}</div>
<div class="cgrid">${list.length?list.map(c=>{
    const info=c.info||{};
    const tags=Array.isArray(info.tags)?info.tags:['Course','Proctored'];
    const chipIcon=t=>t==='Course'?ico('lock',12):t==='Proctored'?ico('shield',12):t==='SEB Required'?ico('shieldcheck',12):t==='Code'?ico('code',12):'';
    const dtLabel=info.cardDate||(info.schedule&&info.schedule.enforceWindow&&info.schedule.ends?`${info.dateLabel} – ${info.schedule.ends.replace(/^.*,\s*/,'')} IST`:`${info.dateLabel||'19 Dec 2026, 09:00 am'}`);
    return`<div class="ccard"><div class="cc-t"><b title="${esc(c.title)}">${esc(c.title)}</b><span class="cc-c ${c.status==='live'?'live':''}">${chipFor(c.status)}</span></div><p class="cc-s">${esc(info.subtitle||'Competitive · Competitive Coding')}</p><p class="cc-d">${esc(info.description||c.title)}</p><div class="cc-st"><span>${ico('users',16)}${c.participants}</span><span>${ico('trophy',16)}${c.problems} problems</span><span>${ico('clock',16)}${dur(c.durationMs)}</span></div><div class="cc-ch">${tags.map(t=>`<span class="${t==='Proctored'?'proc-chip':t==='SEB Required'?'seb-chip':''}">${chipIcon(t)}${esc(t)}</span>`).join('')}</div><div class="cc-dt">${ico('calendar',12)}${esc(dtLabel)}</div><a class="cc-b" href="#contest/${c.id}">View Details</a></div>`;
  }).join(''):'<div class="card mut" style="grid-column:1/-1;text-align:center">No contests match your filters.</div>'}</div>`;
};

function detail(){
  if(!ST)return loading();
  const A=ST.attempt,done=A&&A.status==='done',live=A&&A.status==='live',qDone=live&&window.Quiz&&Quiz.isDone(ST.contest.id,A.startedAt),T=esc(ST.contest.title);
  const info=ST.contest.info||{},sch=info.schedule||{},schSt=ST.contest.scheduleState||{};
  const phase=done?'ended':(schSt.phase||ST.contest.status||'live');
  const upcoming=phase==='upcoming'&&!done,closed=phase==='ended'&&!done;
  const procMode=info.proctoring||'BASIC',accessMode=info.access||'COURSE ONLY',org=info.organizer||'Admin';
  const enterLabel=qDone?'Enter Coding Arena':live?'Resume Quiz':'Enter Arena';
  const waitMs=(upcoming&&schSt.startsAtMs)?Math.max(0,schSt.startsAtMs-Date.now()):0;
  const statusMsg=done
    ?`<small class="mut fin">${ico('checkcircle',13)} You finished this contest — the arena is locked.</small>`
    :upcoming
      ?`<small class="mut fin" style="color:var(--acc)">${ico('clock',13)} Starts ${esc(sch.starts||'')} IST · Starts in <span id="ctWait" class="mono">${fmt(waitMs)}</span></small>`
      :closed
        ?`<small class="mut fin">${ico('clock',13)} Examination ended (${esc(sch.ends||'')} IST) — submissions closed.</small>`
        :qDone
          ?`<small class="mut fin" style="color:var(--grn)">${ico('checkcircle',13)} Technical Aptitude Quiz submitted — ready for coding.</small>`
          :'';
  const actionBtn=done||closed
    ?''
    :upcoming
      ?`<button class="btn enter" disabled style="opacity:.6;cursor:not-allowed">${ico('clock',14)} Opens at ${esc((sch.starts||'').replace(/^.*,\s*/,''))} IST</button>`
      :`<button class="btn enter" onclick="CT.enter('${ST.contest.id}')">${ico('play',14)} ${enterLabel}</button>`;
  const status=`<div class="stbox"><b style="color:var(--grn);font-size:16px">Registered</b><div class="mut">Rank #${A?ST.rank:'—'} · Score: ${ST.score}</div>${statusMsg}</div>${actionBtn}`;
  const rules=sec(['Rules & Settings',`<div class="g2e"><span>${ico('clock',16)}Duration: ${durLong(ST.contest.durationMs)}</span><span>${ico('trophy',16)}Scoring: ICPC</span><span>${ico('code',16)}Max Submissions: ${ST.contest.maxSubs}/problem</span><span>${ico('users',16)}Capacity: ${ST.contest.participants} (unlimited)</span></div>${procMode!=='NONE'&&procMode!=='OFF'?`<div class="proc"><b class="procH">${ico('shield',16)}Proctored Contest (${esc(procMode)})</b><p style="margin-top:10px"><span class="chip">No Copy/Paste</span><span class="chip">No Tab Switch</span><span class="chip">Fullscreen Required</span></p></div>`:''}<p class="mut" style="margin-top:14px">Allowed languages: <b style="color:var(--tx)">PYTHON, JAVA, C, CPP</b></p>`]);
  const n=ST.problems.length||1,pc=Math.round(ST.score/(n*100)*100),solved=Math.round(ST.score/100);
  const results=done?sec(['Your Results',`<div class="g4" style="margin-bottom:16px"><div class="card" style="margin:0"><div class="mut">Rank</div><b style="font-size:26px;color:var(--acc)">#${ST.rank}</b></div><div class="card" style="margin:0"><div class="mut">Score</div><b style="font-size:26px;color:var(--yel)">${ST.score} / ${n*100}</b></div><div class="card" style="margin:0"><div class="mut">Solved</div><b style="font-size:26px;color:var(--grn)">${solved} / ${n}</b></div><div class="card" style="margin:0"><div class="mut">Integrity</div><b style="font-size:26px;color:var(--grn)">${ST.integrity.pct}%</b></div></div><div class="mut" style="margin-bottom:6px">Performance — ${pc}%</div><div class="bar" style="margin-bottom:18px"><i style="width:${pc}%;background:${pc>=50?'var(--grn)':'var(--org)'}"></i></div><table><tr><th>Problem</th><th>Verdict</th><th>Tests passed</th><th>Attempts</th><th>Points</th></tr>${ST.problems.map(p=>{const s=p.my;return`<tr><td><b>${p.id}. ${esc(p.title)}</b></td><td>${s?`<span class="${s.ok?'ok':'bad'}">${esc(s.verdict)}</span>`:'<span class="mut">Not attempted</span>'}</td><td>${s?s.best+' / '+s.total:'—'}</td><td>${s?s.attempts:0}/${ST.contest.maxSubs}</td><td>${s&&s.ok?p.points:0}</td></tr>`}).join('')}</table>`]):'';
  const body=tab==='ov'?sec(['Description',`<p>${esc(info.description||ST.contest.title)}</p>`])+rules+results:tab==='pb'?sec(['Problems',ST.problems.map(p=>{const s=p.my;return`<div class="act"><div><b>${p.id}. ${esc(p.title)}</b><span class="mut">${esc(p.level)} · ${p.points} pts</span></div>${p.locked?'<span class="chip">Locked</span>':s?`<span class="${s.ok?'ok':'bad'}">${esc(s.verdict)}</span>`:`<span class="mut">${live?'Open in arena':done?'Not attempted':'Starts when you enter'}</span>`}</div>`}).join('')]):sec(['Announcements','<p class="mut">No announcements yet.</p>']);
  const c=ST.integrity.counts,ib=[['Tab switches',c.tab],['Window blurs',c.blur],['Paste attempts',c.paste],['Fullscreen exits',c.fs]].map(x=>`<div class="ib"><b class="mono">${x[1]}</b><span>${x[0]}</span></div>`).join('');
  const flags=c.tab+c.blur+c.paste+c.fs,acts=showAct?(ST.events.length?ST.events.map(e=>`<div class="evr"><span class="chip">${esc(e.label)}</span><span class="mono mut">${when(e.at)}</span><div class="mut">${esc(e.note)}</div></div>`).join(''):'<p class="mut">No activity recorded.</p>'):'';
  const row=(a,b)=>`<div class="row" style="padding:7px 0"><span class="mut">${a}</span><b>${b}</b></div>`;
  const intColor=ST.integrity.pct>=85?'var(--grn)':ST.integrity.pct>=60?'var(--yel)':'var(--err)';
  const side=`<div class="card"><h3 style="margin-bottom:16px">Your Status</h3>${status}</div>
<div class="card"><div class="row" style="align-items:flex-start;gap:12px"><div><b class="pint">${ico('shield',18)}My proctoring integrity</b><p class="mut" style="margin-top:6px">What our proctoring recorded about your session. This is visible only to you and the organisers.</p></div><b class="mono" style="color:${intColor};font-size:28px">${ST.integrity.pct}%</b></div><p class="mut" style="margin:16px 0">${flags?'Integrity flags were recorded for this session.':'No integrity flags recorded. Clean session — nice.'}</p><div class="g4s">${ib}</div><button class="lk" onclick="CT.act()">${ico(showAct?'up':'chevdown',14)} ${showAct?'Hide':'Show'} detailed activity</button>${acts}</div>
<div class="card"><h3>Details</h3><p class="mut" style="margin-bottom:10px">All times in IST</p>${row(ico('calendar',16)+' Starts',esc(sch.starts||'19 Dec 2026, 09:00 am'))}${row(ico('calendar',16)+' Ends',esc(sch.ends||'19 Dec 2026, 11:00 am'))}<hr>${row(ico('userplus',16)+' Reg. Opens',esc(sch.regOpens||'19 Dec 2026, 09:00 am'))}${row(ico('userplus',16)+' Reg. Closes',esc(sch.regCloses||'19 Dec 2026, 09:30 am'))}${row(ico('clock',16)+' Duration',durLong(ST.contest.durationMs))}${row(ico('trophy',16)+' Problems',ST.problems.length)}${row(ico('users',16)+' Participants',ST.contest.participants)}${row('Access','<span class="chipc">'+ico('lock',12)+' '+esc(accessMode)+'</span>')}${row('Proctoring','<span class="chipc">'+ico('shield',12)+' '+esc(procMode)+'</span>')}${row('Organizer',esc(org))}</div>
<div class="card"><h3 style="margin-bottom:14px">Quick Links</h3>${[['Editorials','book'],['Certificates','award'],['Virtual Participation','refresh'],['Spaced Repetition','brain']].map(x=>`<button class="ql" onclick="CT.toast('${x[0]} will be available after results are published')">${ico(x[1],16)}${x[0]}</button>`).join('')}<a class="ql" href="#submissions">${ico('filetext',16)}All Submissions</a><button class="lk" style="margin-top:14px" onclick="CT.reset()">${ico('refresh',14)} Reset demo attempt</button></div>`;
  return`<div class="row" style="align-items:flex-start;margin-bottom:20px"><div style="display:flex;gap:28px;align-items:flex-start;flex-wrap:wrap"><a class="back" href="#contests">${ico('arrowleft',16)}Back to contests</a><div><h1 style="display:inline">${T}</h1> <span class="chip" style="vertical-align:middle">${chipFor(phase)}</span><p class="mut" style="font-size:16px;margin-top:6px">COMPETITIVE · ICPC scoring · Competitive Coding</p></div></div><a class="btn2 lnk" style="width:auto;margin:0;padding:11px 22px" href="#contest/${ST.contest.id}/lb">${ico('bars',16)}Leaderboard</a></div>
<div class="ctabs">${[['ov','Overview'],['pb',`Problems (${ST.problems.length})`],['an','Announcements (0)']].map(t=>`<span class="${tab===t[0]?'on':''}" onclick="CT.tab('${t[0]}')" style="cursor:pointer">${t[1]}</span>`).join('')}</div><div class="g2e2"><div>${body}</div><div>${side}</div></div>`;
}

function lb(){
  if(!LB)return loading();
  return`<a class="back" href="#contest/${CID}">${ico('arrowleft',16)}Back to contest</a><h1 style="margin:16px 0 20px">${esc(ST?ST.contest.title:'Contest')} — Leaderboard</h1><div class="card"><table><tr><th>Rank</th><th>Name</th><th>Score</th></tr>${LB.map(r=>`<tr style="${r.you?'background:var(--acc-soft)':''}"><td>#${r.rank}</td><td>${esc(r.name)}${r.you?' (you)':''}</td><td>${r.score}</td></tr>`).join('')}</table></div>`;
}

function arenaHost(){
  if(!ST)return loading();
  if(!ST.attempt||ST.attempt.status!=='live'){setTimeout(()=>{location.hash='contest/'+CID});return''}
  return`<div id="arena" class="a2"></div>`;
}

P.contest=()=>{
  if(ERR&&!ST)return loading();
  const a=ROUTE.split('/'),cid=a[1]||'cie3-ak';
  if(cid==='dummy')return`<a class="back" href="#contests">${ico('arrowleft',16)}Back to contests</a><h1 style="margin:16px 0">CIE 1 Dummy <span class="chip">Archived</span></h1><div class="card mut">This contest has been archived and has no participants.</div>`;
  CID=cid;
  return a[2]==='arena'?arenaHost():a[2]==='lb'?lb():detail();
};

P.submissions=()=>{
  const H=`<h1 class="ph sh">${ico('history',32)} My Submissions</h1><p class="ps" style="max-width:700px">Every problem you've attempted — practice + contest — sorted by most recent. Click a row to see the code you wrote and the per-test verdict.</p>`;
  if(!SUBS)return H+loading();
  const S=SUBS;
  const allRows=S.rows.filter(r=>{
    const src=r.source||'contest';
    return (S_SRC==='all'||src===S_SRC)&&(S_VER==='all'||r.verdict===S_VER)&&(S_LANG==='all'||r.language===S_LANG);
  });
  const totalPages=Math.max(1,Math.ceil(allRows.length/S_SIZE));
  if(S_PAGE>totalPages)S_PAGE=totalPages;
  const startIdx=(S_PAGE-1)*S_SIZE;
  const rows=allRows.slice(startIdx,startIdx+S_SIZE);
  const langs=[...new Set(S.rows.map(r=>r.language))];
  const pCnt=S.practice!=null?S.practice:S.rows.filter(r=>r.source==='practice').length;
  const cCnt=S.contest!=null?S.contest:(S.total-pCnt);
  const ST4=[['TOTAL SUBMISSIONS',S.total,'Across practice + contest',''],['ACCEPTED',S.accepted,'Got AC at least once','checkcircle'],['PRACTICE',pCnt,'Outside any contest','code'],['CONTEST',cCnt,'Inside contests / live rounds','trophy']];
  const srcCell=r=>{
    if((r.source||'contest')==='practice')return`<span class="chipc">Practice</span>`;
    return`<div style="display:flex;flex-direction:column;gap:2px"><span class="chipc" style="width:fit-content">${esc(r.problem_id)}</span><small class="mut" style="max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.contest)}</small></div>`;
  };
  const pager=allRows.length?`<div class="row" style="padding:14px 18px;border-top:1px solid var(--bd-subtle);align-items:center;gap:12px;flex-wrap:wrap"><span class="mut14">Page ${S_PAGE} of ${totalPages}</span><div style="display:flex;align-items:center;gap:8px"><select class="sel" style="width:104px;height:36px" onchange="CT.setSubSize(this.value)">${[10,25,50,100].map(n=>`<option value="${n}" ${S_SIZE===n?'selected':''}>${n} / page</option>`).join('')}</select><button class="vbtn" style="height:36px;padding:0 12px" ${S_PAGE<=1?'disabled':''} onclick="CT.setSubPage(${S_PAGE-1})" aria-label="Previous page">${ico('chevleft',15)}</button><button class="vbtn" style="height:36px;padding:0 12px" ${S_PAGE>=totalPages?'disabled':''} onclick="CT.setSubPage(${S_PAGE+1})" aria-label="Next page">${ico('chevright',15)}</button></div></div>`:'';
  return`${H}<div class="g4s4">${ST4.map(s=>`<div class="sc4"><div class="sl4">${s[3]?ico(s[3],14):''}${s[0]}</div><b>${s[1]}</b><span>${s[2]}</span></div>`).join('')}</div>
<div class="fcard"><div class="fl"><label>Source</label><select class="sel" style="width:128px" onchange="CT.setSubFilter('src',this.value)"><option value="all" ${S_SRC==='all'?'selected':''}>All sources</option><option value="practice" ${S_SRC==='practice'?'selected':''}>Practice</option><option value="contest" ${S_SRC==='contest'?'selected':''}>Contest</option></select></div><div class="fl"><label>Verdict</label><select class="sel" style="width:178px" onchange="CT.setSubFilter('ver',this.value)"><option value="all" ${S_VER==='all'?'selected':''}>All verdicts</option><option value="Accepted" ${S_VER==='Accepted'?'selected':''}>Accepted</option><option value="Wrong Answer" ${S_VER==='Wrong Answer'?'selected':''}>Wrong Answer</option><option value="Compilation Error" ${S_VER==='Compilation Error'?'selected':''}>Compilation Error</option><option value="Runtime Error" ${S_VER==='Runtime Error'?'selected':''}>Runtime Error</option><option value="Time Limit Exceeded" ${S_VER==='Time Limit Exceeded'?'selected':''}>Time Limit Exceeded</option></select></div><div class="fl"><label>Language</label><select class="sel" style="width:148px" onchange="CT.setSubFilter('lang',this.value)"><option value="all" ${S_LANG==='all'?'selected':''}>All languages</option>${langs.map(l=>`<option value="${esc(l)}" ${S_LANG===l?'selected':''}>${esc(l)}</option>`).join('')}</select></div><span class="fm">${allRows.length} submissions</span></div>
<div class="tcard"><table class="stbl"><tr><th>Problem</th><th>Source</th><th>Verdict</th><th>Score</th><th>Language</th><th>Time</th><th>Submitted</th><th>Action</th></tr>${rows.length?rows.map(r=>`<tr><td><b>${esc(r.title)}</b>${(r.source||'contest')==='practice'?'':`<small>${esc(r.contest)} · ${esc(r.problem_id)}</small>`}</td><td>${srcCell(r)}</td><td><span class="vd ${r.verdict==='Accepted'?'ok':'bad'}">${r.verdict==='Accepted'?ico('checkcircle',13):''} ${esc(r.verdict)}</span></td><td>${r.passed}/${r.total}</td><td class="lg2">${esc(r.language)}</td><td>${r.time_ms}ms</td><td>${new Date(r.created_at).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})}</td><td><button class="vbtn" onclick="CT.viewSub(${r.id})">View</button></td></tr>`).join(''):'<tr><td colspan="8" class="mut" style="padding:28px 0">No submissions match your filters.</td></tr>'}</table>${pager}</div>`;
};

window.afterRender=full=>{
  clearInterval(TI);
  const a=full.split('/');
  if(a[0]==='contest'&&a[1]&&a[1]!=='dummy'){
    if(CID!==a[1]){CID=a[1];ST=null;LB=null;loaded=''}
  }
  if(loaded!==full){
    loaded=full;
    if(TOK.get()){
      if(a[0]==='contest'&&a[1]&&a[1]!=='dummy'){a[2]==='lb'?loadLB(a[1]):load(a[1])}
      else if(a[0]==='contests')loadList();
      else if(a[0]==='submissions')loadSubs();
    }
  }
  if(!/\/arena$/.test(full)&&!/^quiz\//.test(full)){window.Quiz&&Quiz.forget&&Quiz.forget()}
  if(a[0]==='contest'&&a[1]&&a[1]!=='dummy'&&!a[2]&&ST&&ST.contest&&ST.contest.id===a[1]){
    const schSt=ST.contest.scheduleState||{};
    if(schSt.phase==='upcoming'&&schSt.startsAtMs&&!(ST.attempt&&ST.attempt.status==='done')){
      const tickWait=()=>{
        const el=document.getElementById('ctWait');
        const left=schSt.startsAtMs-Date.now();
        if(el)el.textContent=fmt(left);
        if(left<=0){clearInterval(TI);TI=null;load(a[1])}
      };
      tickWait();
      TI=setInterval(tickWait,1000);
    }
  }
  if(/^quiz\/(.+)$/.test(full)){
    const qid=full.split('/')[1];
    window.Arena&&Arena.forget&&Arena.forget();
    (async()=>{
      if(window.SafeExamBrowser)await verifySebSession(qid,true,'quiz');
      window.Quiz&&Quiz.mount(qid,'standalone',20,'standalone');
    })();
    const o=document.getElementById('fso');if(o&&!needsBrowserFs()&&o.style.display==='flex')o.style.display='none';
    TI=setInterval(()=>{const o=document.getElementById('fso');if(o&&needsBrowserFs()&&!document.fullscreenElement&&document.documentElement.requestFullscreen&&o.style.display!=='flex')o.style.display='flex'},1000);
    return;
  }
  if(/\/arena$/.test(full)&&ST&&ST.attempt&&ST.attempt.status==='live'){
    const sb=ST.contest&&ST.contest.seb;
    if((window.SEB_REQ||(sb&&sb.required))&&!(sb&&sb.verified)){sebModal(CID,sb);location.hash='contest/'+CID;return}
    if(window.Quiz&&!Quiz.isDone(CID,ST.attempt.startedAt)){
      window.Arena&&Arena.forget&&Arena.forget();
      Quiz.mount(CID,ST.attempt.startedAt);
    }else{
      window.Quiz&&Quiz.forget&&Quiz.forget();
      window.Arena&&Arena.mount&&Arena.mount();
    }
    const tick=()=>{
      const left=deadline-Date.now();
      CTX.tickNow();
      if(left<=0){clearInterval(TI);CT.finish(true);return}
      const o=document.getElementById('fso');
      if(o&&needsBrowserFs()&&!document.fullscreenElement&&document.documentElement.requestFullscreen&&o.style.display!=='flex')o.style.display='flex';
    };
    tick();
    TI=setInterval(tick,1000);
  }
};
})();
