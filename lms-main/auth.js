/* Public landing, sign-in, registration, password recovery, persistent session bootstrap & sign-out. */
(()=>{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const EMAIL_RE=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isLight=()=>document.documentElement.getAttribute('data-theme')==='light';
const SECT=[['approach','Our approach','AI that assists. People who decide.',[['AI does the routine','Drafting, grading support and reminders are automated.'],['Faculty keep judgement','Every grade, flag and decision stays with a person.'],['One source of truth','Courses, assessments and evidence live together.']]],
['what','What it does','Everything a department needs, in one platform.',[['Teaching','Courses, lessons, quizzes and live sessions.'],['Assessment','Proctored contests, CIEs and coding problems.'],['Placement readiness','Skill analytics, aptitude and AI interviews.']]],
['who','Who it’s for','Built for the whole department.',[['Students','Practice, compete and track your readiness.'],['Faculty','Create, run and review assessments faster.'],['HoDs & admins','See outcomes across batches and sections.']]],
['accr','Accreditation','Evidence collected as you teach.',[['CO–PO attainment','Mapped automatically from assessments.'],['Reports','NBA / NAAC-ready exports.'],['Audit trail','Every change is recorded and traceable.']]],
['trust','Trust & security','Integrity by design.',[['Proctoring','Fullscreen, tab and paste monitoring.'],['Access control','Role-based permissions for every user.'],['Privacy','Student data stays within the institution.']]]];
const toast=m=>window.CT&&CT.toast(m);

window.SEB_JS_PROOF=null;window.SEB_TOKEN=null;
const SEB_JS_TIMEOUT_MS=1200;
const SEB_PROTECTED_RE=/^\/(contests|quizzes)(\/|$)/;
let _sebJsInflight=null,_sebJsReadyUrl='';
const sebPageUrl=()=>((typeof location!=='undefined'&&location.href)||'').split('#')[0];
const hasSebJsApi=()=>Boolean(window.SafeExamBrowser&&window.SafeExamBrowser.security&&typeof window.SafeExamBrowser.security.updateKeys==='function');
function captureSebJsKeys(opts={}){
  const timeoutMs=Number.isFinite(opts.timeoutMs)&&opts.timeoutMs>0?opts.timeoutMs:SEB_JS_TIMEOUT_MS;
  const url=sebPageUrl();
  if(!hasSebJsApi())return Promise.resolve(null);
  return new Promise(resolve=>{
    let settled=false;
    const finish=val=>{if(settled)return;settled=true;clearTimeout(timer);resolve(val)};
    const timer=setTimeout(()=>finish(null),timeoutMs);
    try{
      const ret=window.SafeExamBrowser.security.updateKeys((ck,bek)=>{
        const cleanCk=typeof ck==='string'?ck.trim():'';
        const cleanBek=typeof bek==='string'?bek.trim():'';
        if(cleanCk||cleanBek){
          const proof={ck:cleanCk,bek:cleanBek,url};
          window.SEB_JS_PROOF=proof;
          _sebJsReadyUrl=url;
          finish(proof);
        }else{
          finish(null);
        }
      });
      if(ret&&typeof ret.catch==='function')ret.catch(()=>finish(null));
    }catch(e){
      finish(null);
    }
  });
}
function ensureSebJsKeys(opts={}){
  if(!hasSebJsApi())return Promise.resolve(null);
  const url=sebPageUrl();
  const force=Boolean(opts.force);
  if(!force&&window.SEB_JS_PROOF&&_sebJsReadyUrl===url&&(window.SEB_JS_PROOF.ck||window.SEB_JS_PROOF.bek)){
    return Promise.resolve(window.SEB_JS_PROOF);
  }
  if(!force&&_sebJsInflight)return _sebJsInflight;
  const p=captureSebJsKeys(opts).finally(()=>{if(_sebJsInflight===p)_sebJsInflight=null});
  _sebJsInflight=p;
  return p;
}
function resetSebJsKeys(){
  window.SEB_JS_PROOF=null;
  window.SEB_TOKEN=null;
  _sebJsInflight=null;
  _sebJsReadyUrl='';
}
window.captureSebJsKeys=captureSebJsKeys;
window.ensureSebJsKeys=ensureSebJsKeys;
window.resetSebJsKeys=resetSebJsKeys;
ensureSebJsKeys();

window.api=async(method,url,body)=>{
  if(hasSebJsApi()&&SEB_PROTECTED_RE.test(url)){
    await ensureSebJsKeys();
  }
  const t=TOK.get();
  const hdr={'Content-Type':'application/json',...(t&&t!=='cookie'?{Authorization:'Bearer '+t}:{})};
  if(window.SEB_TOKEN)hdr['X-SEB-Token']=window.SEB_TOKEN;
  if(window.SEB_JS_PROOF){
    if(window.SEB_JS_PROOF.ck)hdr['X-SEB-JS-CK']=window.SEB_JS_PROOF.ck;
    if(window.SEB_JS_PROOF.bek)hdr['X-SEB-JS-BEK']=window.SEB_JS_PROOF.bek;
    if(window.SEB_JS_PROOF.url)hdr['X-SEB-JS-URL']=window.SEB_JS_PROOF.url;
  }
  try{
    const r=await fetch('/api'+url,{method,credentials:'same-origin',headers:hdr,body:body===undefined?undefined:JSON.stringify(body)});
    let d={};try{d=await r.json()}catch(e){}
    if(r.status===401&&t&&!url.startsWith('/auth/')&&url!=='/me'){
      try{sessionStorage.setItem('lmsNext',location.hash.slice(1))}catch(e){}
      TOK.clear();window.APP&&APP.clearOverview&&APP.clearOverview();window.CT&&CT.clear();location.hash='login';render();
    }
    return{ok:r.ok,status:r.status,data:d||{}};
  }catch(e){
    return{ok:false,status:0,data:{error:'Cannot reach the server. Please check your connection and try again.'}};
  }
};

/* ---------- shared public chrome (header, card, fields) ---------- */
const ROLES={
  faculty:{badge:'For teaching staff',title:'Less paperwork. More teaching.',sub:'The documentation a department owes an accreditation body is assembled from the teaching you were doing anyway, instead of being reconstructed from memory the week before a visit.',items:[['Course planning that starts from your syllabus','A first draft in minutes, which you then correct — the plan remains yours.'],['Marking help you stay in control of','Suggested marks with reasons attached. Nothing is released until you agree.'],['Evidence collected as you go','The record builds itself through the term rather than in a panic at the end.'],['One place for a course','Material, practicals, assessment and attendance stop living in four systems.']]},
  students:{badge:'For students',title:'Practice, feedback and progress in one record.',sub:'Everything a student needs for coursework, labs, contests and placement readiness stays connected to the courses they are taking.',items:[['In-browser coding workspace','Write, test and submit code across languages without local setup friction.'],['Hints that help you learn','Guided feedback on mistakes instead of copy-paste answers.'],['Clear assessment rubrics','See how marks and outcomes were earned on every submission.'],['Long-term skill profile','Track coding, quiz and placement readiness growth across semesters.']]},
  placements:{badge:'For placement teams',title:'Readiness backed by real coursework.',sub:'Replace one-off mock snapshots with a verified, multi-semester picture of problem-solving, aptitude and technical depth.',items:[['Recruiter-aligned practice','Coding contests, technical aptitude and structured interview prep.'],['Cohort-wide visibility','Spot strengths and skill gaps across batches and sections early.'],['Verified coding history','Assessments run in proctored environments with integrity logs.'],['Actionable readiness reports','Export cohort readiness summaries without manual spreadsheets.']]},
  leadership:{badge:'For HoDs & leadership',title:'Honest numbers across every department.',sub:'See course delivery, assessment progress and outcome attainment live from the work happening in classrooms and labs.',items:[['Department-wide overview','Track syllabi, internal assessments and attainment from one dashboard.'],['Audit-ready accreditation','Every CO–PO figure traces back to actual student assessments.'],['Role-scoped governance','Faculty, coordinators, HoDs and admins see exactly what they need.'],['Institution-hosted data','Runs on infrastructure your college owns and controls.']]}
};
const LP_NAV=()=>{const au=TOK.get();
  const links=SECT.map(s=>`<a href="#landing" onclick="return AUTH.nav(event,'${s[0]}')">${s[1]}</a>`).join('');
  const cta=`<button type="button" class="lp-cta" onclick="AUTH.demo()">Request a walkthrough ${ico('arrowright',15)}</button>`;
  return`<div class="lp-nav" id="aunav" role="banner"><div class="lp-nav-in">
<a class="lp-brand" href="#landing" aria-label="BMSCE LMS home"><i>${brandIco(20)}</i><span>BMSCE LMS</span></a>
<nav class="lp-links" aria-label="Main">${links}</nav>
<div class="lp-act">${au?'<a class="lp-si" href="#dashboard">Dashboard</a>':'<a class="lp-si" href="#login">Sign In</a>'}${cta}
<button type="button" class="lp-burg" id="auBurg" onclick="AUTH.menu()" aria-label="Open menu" aria-expanded="false" aria-controls="aumenu">${ico('menu',20)}</button></div></div>
<nav class="lp-menu" id="aumenu" aria-label="Mobile">${links}${cta}</nav></div>`};
const ROLE_CARD=k=>{const r=ROLES[k]||ROLES.faculty;return`<span class="lp-rbadge">${r.badge}</span><h3>${r.title}</h3><p class="lp-rsub">${r.sub}</p><div class="lp-rgrid">${r.items.map(i=>`<div class="lp-rit">${ico('checkcircle',16)}<div><b>${i[0]}</b><p>${i[1]}</p></div></div>`).join('')}</div>`};
const G_ICO=`<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"/><path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"/><path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>`;
const GH_ICO=`<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/></svg>`;
const RIGHT_PANEL=`<section class="sgr" aria-label="BMSCE LMS overview">
<a class="sgr-brand" href="#landing" aria-label="BMSCE LMS home"><i>${brandIco(20)}</i><span>BMSCE LMS</span></a>
<div class="sgr-hero"><h1>Academic learning and coding practice, unified.</h1><p>Manage coursework, run programming assessments, and track academic outcomes for students and faculty in one workspace.</p></div>
<div class="sgr-feats">
<div class="sgr-fc"><span class="sgr-ic">${ico('book',17)}</span><div><b>Structured coursework</b><p>Modules, lectures, assignments, and live sessions organized per cohort.</p></div></div>
<div class="sgr-fc"><span class="sgr-ic">${ico('codexml',17)}</span><div><b>Verified coding assessments</b><p>Automated evaluation across algorithms, SQL, and lab exercises.</p></div></div>
<div class="sgr-fc"><span class="sgr-ic">${ico('grad',17)}</span><div><b>Outcome and readiness tracking</b><p>Gradebooks, CO attainment, and placement readiness analytics.</p></div></div>
</div>
<div class="sgr-foot"><span>© 2027 B.M.S. College of Engineering</span><span class="sgr-fl"><a href="#landing" onclick="return AUTH.nav(event,'trust')">Terms</a><a href="#landing" onclick="return AUTH.nav(event,'trust')">Privacy</a></span></div>
</section>`;
const SHELL=(active,inner)=>`<div class="sg"><div class="sgl">${inner}</div>${RIGHT_PANEL}</div>`;
const HEAD=(title,sub)=>`<h1 class="sgh" id="auh">${title}</h1><p class="sgsub">${sub}</p><div class="aualert" id="aualert" role="alert" aria-live="assertive"></div>`;
const BTN=label=>`<button class="sgbtn" id="aubtn" type="submit" data-label="${label}"><span class="ausp" aria-hidden="true"></span><span class="aubl">${label}</span></button>`;
const FIELD=o=>`<div class="aufld sgfld" id="f-${o.id}"><div class="sglrow"><label for="${o.id}">${o.label}</label>${o.aside||''}</div>
<div class="sginw${o.pw?' haspw':''}"><input id="${o.id}" class="sgin" type="${o.type}" placeholder="${o.ph}" autocomplete="${o.ac}"${o.max?` maxlength="${o.max}"`:''}${o.type==='email'?' inputmode="email" autocapitalize="none" spellcheck="false"':''} aria-describedby="${o.id}-err${o.hint?` ${o.id}-hint`:''}" oninput="AUTH.clr('${o.id}')">${o.pw?`<button type="button" class="sgeye" onclick="AUTH.eye('${o.id}',this)" aria-label="Show password" aria-pressed="false" aria-controls="${o.id}">${ico('eye',16)}</button>`:''}</div>
${o.hint||''}<p class="auerr" id="${o.id}-err">${ico('warn',14)}<span></span></p></div>`;
const STATE=(icon,kind,title,body,actions,foot)=>`<div class="sgcard"><div class="sgbody austate" role="status"><span class="aubadge ${kind}">${ico(icon,22)}</span><h1 class="sgh" id="auh">${title}</h1><p class="sgsub">${body}</p>${actions}</div>${foot?`<div class="sgfoot">${foot}</div>`:''}</div>`;

function setErr(id,msg){const f=$('f-'+id),i=$(id);if(!f)return;f.classList.toggle('bad',!!msg);f.querySelector('.auerr span').textContent=msg||'';if(i){msg?i.setAttribute('aria-invalid','true'):i.removeAttribute('aria-invalid')}}
function alertMsg(msg,kind){const a=$('aualert');if(!a)return;if(!msg){a.className='aualert';a.innerHTML='';return}a.className='aualert show '+(kind||'err');a.innerHTML=`${ico(kind==='ok'?'checkcircle':'warn',16)}<span>${esc(msg)}</span>`}
function busy(on,label){AUTH.busy=on;const b=$('aubtn');if(!b)return;b.disabled=on;b.classList.toggle('loading',on);b.setAttribute('aria-busy',on?'true':'false');b.querySelector('.aubl').textContent=on?label:b.dataset.label}
function focusBad(){const i=document.querySelector('.aufld.bad .sgin,.aufld.bad .auin');i&&i.focus()}
const failMsg=r=>r.status===0?'We couldn’t reach the server. Check your connection and try again.':r.status===429?(r.data.error||'Too many attempts. Please wait a few minutes and try again.'):r.status>=500?'Something went wrong on our side. Please try again in a moment.':(r.data.error||'Something went wrong. Please try again.');
function checkEmail(id){const v=$(id).value.trim();if(!v){setErr(id,'Enter your email address.');return null}if(!EMAIL_RE.test(v)||v.length>120){setErr(id,'Enter a valid email address, like name@bmsce.ac.in.');return null}return v}
function checkNewPw(id,id2){const pw=$(id).value,pw2=$(id2).value;let ok=true;
  if(!pw){setErr(id,'Create a password.');ok=false}else if(pw.length<6){setErr(id,'Password must be at least 6 characters.');ok=false}else if(pw.length>128){setErr(id,'Password must be 128 characters or fewer.');ok=false}else if(!pw.trim()){setErr(id,'Password cannot be only spaces.');ok=false}
  if(!pw2){setErr(id2,'Confirm your password.');ok=false}else if(pw&&pw2!==pw){setErr(id2,'Passwords don’t match.');ok=false}
  return ok?pw:null}
function strength(pw){if(!pw)return[0,''];if(pw.length<6)return[1,'Too short'];let s=0;if(pw.length>=8)s++;if(pw.length>=12)s++;if(/[a-z]/.test(pw)&&/[A-Z]/.test(pw))s++;if(/\d/.test(pw))s++;if(/[^A-Za-z0-9]/.test(pw))s++;return s<=1?[1,'Weak']:s===2?[2,'Fair']:s===3?[3,'Good']:[4,'Strong']}
const METER=id=>`<div class="aumeter" id="${id}-hint" data-s="0" aria-live="polite"><div class="aubars"><i></i><i></i><i></i><i></i></div><span>Use 8+ characters with a mix of letters, numbers &amp; symbols.</span></div>`;
function finishSignIn(r){
  TOK.set('cookie');
  try{localStorage.setItem('lmsUser',JSON.stringify(r.data.user))}catch(x){}
  window.CT&&CT.clear();window.APP&&APP.clearOverview&&APP.clearOverview();
  let nx='';try{nx=sessionStorage.getItem('lmsNext')||'';sessionStorage.removeItem('lmsNext')}catch(x){}
  location.hash=nx&&!/^(landing|login|signup|forgot|reset|change-password)\b/.test(nx)?nx:'dashboard';
  render();
  if(window.APP&&APP.refreshOverview)APP.refreshOverview();
}

window.AUTH={busy:false,booted:false,sentTo:null,resetState:null,rt:'',lpRole:'faculty',publicSignupEnabled:false,configLoaded:false,
 go(id){const e=$('s-'+id);e&&e.scrollIntoView({behavior:'smooth'})},
 role(k){AUTH.lpRole=k;document.querySelectorAll('.lp-rtab').forEach(b=>b.classList.toggle('on',b.dataset.r===k));const c=$('lpRoleCard');if(c)c.innerHTML=ROLE_CARD(k)},
 nav(e,id){e&&e.preventDefault();AUTH.menu(false);if((window.ROUTE||'')==='landing')AUTH.go(id);else{location.hash='landing';setTimeout(()=>AUTH.go(id),60)}return false},
 demo(){AUTH.menu(false);toast('Thanks! The BMSCE LMS team will reach out to schedule your walkthrough.')},
 oauth(p){toast(`${p} sign-in is currently disabled. Please sign in with your email and password.`)},
 menu(force){const n=$('aunav'),b=$('auBurg');if(!n)return;const open=force===undefined?!n.classList.contains('open'):!!force;n.classList.toggle('open',open);if(b){b.setAttribute('aria-expanded',open?'true':'false');b.setAttribute('aria-label',open?'Close menu':'Open menu')}},
 theme(){if(window.APP&&APP.toggleTheme)APP.toggleTheme();const b=$('auThemeBtn'),lt=isLight();if(b){b.innerHTML=ico(lt?'sun':'moon',18);b.title=lt?'Switch to dark mode':'Switch to light mode';b.setAttribute('aria-label',b.title)}},
 eye(id,b){const i=$(id);if(!i)return;const show=i.type==='password';i.type=show?'text':'password';b.innerHTML=ico(show?'eyeoff':'eye',18);b.setAttribute('aria-pressed',show?'true':'false');b.setAttribute('aria-label',show?'Hide password':'Show password')},
 clr(id){setErr(id,'');alertMsg('');if(id==='pw'&&$('pw-hint')){const[s,l]=strength($('pw').value),m=$('pw-hint');m.dataset.s=s;m.querySelector('span').textContent=l?`Password strength: ${l}`:'Use 8+ characters with a mix of letters, numbers & symbols.'}if(id==='pw'&&$('pw2')&&$('pw2').value)setErr('pw2','')},
 swap(){location.hash=(window.ROUTE||'')==='signup'?'login':'signup'},
 async loadConfig(){
  const r=await api('GET','/auth/config');
  AUTH.publicSignupEnabled=Boolean(r.ok&&r.data&&r.data.publicSignupEnabled);
  AUTH.configLoaded=true;
  if((window.ROUTE||'')==='login'||(window.ROUTE||'')==='signup')render();
 },
 async boot(){
  if(AUTH.booted)return;AUTH.booted=true;
  const cfgP=AUTH.loadConfig();
  const r=await api('GET','/me');
  await cfgP;
  if(r.ok&&r.data&&r.data.user){
    TOK.set('cookie');
    try{localStorage.setItem('lmsUser',JSON.stringify(r.data.user))}catch(x){}
    const cur=(location.hash.slice(1)||'landing').split('?')[0];
    if(cur==='login'){
      let nx='';try{nx=sessionStorage.getItem('lmsNext')||'';sessionStorage.removeItem('lmsNext')}catch(x){}
      if(nx&&!/^(landing|login|signup|forgot|reset|change-password)\b/.test(nx))location.hash=nx;
    }
    if(window.APP&&APP.refreshOverview)await APP.refreshOverview();
    render();
  }else if(TOK.get()){
    TOK.clear();window.APP&&APP.clearOverview&&APP.clearOverview();window.CT&&CT.clear();
    if(!/^(landing|login|signup|forgot|reset)$/.test((location.hash.slice(1)||'landing').split('?')[0]))location.hash='login';
    render();
  }
 },
 async login(e){
  e.preventDefault();if(AUTH.busy)return;alertMsg('');setErr('em','');setErr('pw','');
  const em=checkEmail('em'),pw=$('pw').value;
  if(!pw)setErr('pw','Enter your password.');
  if(!em||!pw){focusBad();return}
  busy(true,'Signing in…');
  const r=await api('POST','/auth/login',{email:em,password:pw});
  busy(false);
  if(!r.ok){
    if(r.status===401){alertMsg('Incorrect email or password. Please try again.');const p=$('pw');if(p){p.focus();p.select()}}
    else if(r.status===400)alertMsg(r.data.error||'Enter your email and password.');
    else alertMsg(failMsg(r));
    return;
  }
  finishSignIn(r);
 },
 async register(e){
  e.preventDefault();if(AUTH.busy)return;alertMsg('');['nm','em','pw','pw2'].forEach(k=>setErr(k,''));
  const nm=$('nm').value.replace(/\s+/g,' ').trim();
  if(!nm)setErr('nm','Enter your full name.');else if(nm.length>80)setErr('nm','Name must be 80 characters or fewer.');
  const em=checkEmail('em'),pw=checkNewPw('pw','pw2');
  if(!nm||nm.length>80||!em||!pw){focusBad();return}
  busy(true,'Creating account…');
  const r=await api('POST','/auth/register',{name:nm,email:em,password:pw});
  busy(false);
  if(!r.ok){
    if(r.status===409){setErr('em','An account with this email already exists. Sign in instead.');focusBad()}
    else if(r.status===400)alertMsg(r.data.error||'Please check your details and try again.');
    else alertMsg(failMsg(r));
    return;
  }
  finishSignIn(r);
 },
 async forgot(e){
  e.preventDefault();if(AUTH.busy)return;alertMsg('');setErr('em','');
  const em=checkEmail('em');if(!em){focusBad();return}
  busy(true,'Sending reset link…');
  const r=await api('POST','/auth/forgot',{email:em});
  busy(false);
  if(!r.ok){r.status===400?setErr('em',r.data.error||'Enter a valid email address.'):alertMsg(failMsg(r));return}
  AUTH.sentTo=em;render();
 },
 retry(){AUTH.sentTo=null;render()},
 async checkReset(){
  if(!AUTH.rt)return;
  const r=await api('POST','/auth/reset/verify',{token:AUTH.rt});
  if((window.ROUTE||'')!=='reset')return;
  if(!r.ok&&r.status===400){try{sessionStorage.removeItem('lmsResetTok')}catch(x){}AUTH.rt='';AUTH.resetState='invalid';render()}
  else if(!r.ok)alertMsg(failMsg(r));
 },
 async reset(e){
  e.preventDefault();if(AUTH.busy)return;alertMsg('');setErr('pw','');setErr('pw2','');
  const pw=checkNewPw('pw','pw2');if(!pw){focusBad();return}
  busy(true,'Updating password…');
  const r=await api('POST','/auth/reset',{token:AUTH.rt,password:pw});
  busy(false);
  if(!r.ok){
    if(r.status===400&&/invalid or has expired/i.test(r.data.error||'')){try{sessionStorage.removeItem('lmsResetTok')}catch(x){}AUTH.rt='';AUTH.resetState='invalid';render()}
    else alertMsg(failMsg(r));
    return;
  }
  try{sessionStorage.removeItem('lmsResetTok')}catch(x){}
  AUTH.rt='';
  if(TOK.get()){TOK.clear();window.APP&&APP.clearOverview&&APP.clearOverview();window.CT&&CT.clear()}
  AUTH.resetState='done';render();
 },
 async out(){
  await api('POST','/auth/logout',{});
  resetSebJsKeys();
  TOK.clear();window.APP&&APP.clearOverview&&APP.clearOverview();window.CT&&CT.clear();
  location.hash='landing';render();
 }
};

/* ---------- landing ---------- */
P.landing=()=>{const au=TOK.get(),rk=AUTH.lpRole||'faculty';return`<div class="lp">${LP_NAV()}
<section class="lp-hero">
  <span class="lp-pill-o">${ico('sparkles',14)} AI that assists. People who decide.</span>
  <h1>Teaching, assessment and<br>accreditation in <span class="lp-purp">one place</span></h1>
  <p class="lp-hsub">A single platform for engineering departments — built so that AI carries the routine work, and your faculty keep every judgement that matters.</p>
  <div class="lp-hbt">${au?'<a class="lp-cta lg" href="#dashboard">Open Dashboard '+ico('arrowright',16)+'</a><a class="lp-wbtn" href="#contests">View Contests</a>':'<button type="button" class="lp-cta lg" onclick="AUTH.demo()">Request a walkthrough '+ico('arrowright',16)+'</button><a class="lp-wbtn" href="#login">Sign in</a>'}</div>
  <div class="lp-trust">
    <div><span class="lti o">${ico('eye',17)}</span><p>Every AI judgement reviewed by a person</p></div>
    <div><span class="lti g">${ico('bars',17)}</span><p>Outcome attainment from real coursework</p></div>
    <div><span class="lti b">${ico('boxes',17)}</span><p>Runs on your own infrastructure</p></div>
    <div><span class="lti p">${ico('route',17)}</span><p>One platform, one login, one record</p></div>
  </div>
</section>

<section class="lp-strip">
  <p class="lp-slbl">BUILT FOR INDIAN ENGINEERING EDUCATION</p>
  <div class="lp-schips">
    <span>${ico('building',14)} Outcome-based education</span>
    <span>${ico('building',14)} NBA-aligned reporting</span>
    <span>${ico('building',14)} Washington Accord graduate attributes</span>
    <span>${ico('building',14)} Autonomous &amp; affiliated curricula</span>
  </div>
</section>

<section class="lp-dark" id="s-approach">
  <div class="lp-in">
    <span class="lp-dpill">${ico('shield',14)} Our approach to AI</span>
    <h2>AI does the work. <span class="lp-org">You keep the<br>judgement.</span></h2>
    <p class="lp-dsub">Used carelessly, AI quietly takes over the part of education that was never meant to be automated — the thinking. We built this platform the other way round. AI drafts, suggests and prepares; a teacher decides. Nothing a student is graded on, and nothing an accreditation report claims, is ever settled by a machine on its own.</p>
    <div class="lp-dgrid">
      <div class="lp-dcard"><span class="lp-dic o">${ico('checkcircle',17)}</span><h3>A teacher confirms every mark</h3><p>AI proposes a score and shows its reasoning. It is a suggestion until a faculty member accepts it, and the record says who did.</p></div>
      <div class="lp-dcard"><span class="lp-dic o">${ico('msg',17)}</span><h3>Help that makes students think</h3><p>Students get guidance, hints and questions back — not finished answers they can hand in without understanding.</p></div>
      <div class="lp-dcard"><span class="lp-dic o">${ico('eye',17)}</span><h3>Work you can stand behind</h3><p>Assessment is designed so you can tell what a student genuinely did, which is what makes the resulting attainment figures worth reporting.</p></div>
      <div class="lp-dcard"><span class="lp-dic o">${ico('lock',17)}</span><h3>Nothing invented</h3><p>Reports are built from the coursework that actually happened. Where a number cannot be evidenced, the platform says so rather than filling the gap.</p></div>
    </div>
  </div>
</section>

<section class="lp-sec">
  <div class="lp-in">
    <h2>Fewer systems that <span class="lp-purp">disagree<br>with each other</span></h2>
    <p class="lp-sub">Most departments run separate tools for teaching, coding practice, assessment and compliance. None of them share a record, so the same student exists four times over and no two systems agree on how they are doing.</p>
    <div class="lp-fgrid">
      <div class="lp-fitem"><span class="lp-ic p">${ico('book',17)}</span><span>Course delivery and material</span></div>
      <div class="lp-fitem"><span class="lp-ic p">${ico('filecode',17)}</span><span>Programming practice and evaluation</span></div>
      <div class="lp-fitem"><span class="lp-ic p">${ico('swords',17)}</span><span>Contests and practical assessment</span></div>
      <div class="lp-fitem"><span class="lp-ic p">${ico('activity',17)}</span><span>Placement preparation</span></div>
      <div class="lp-fitem"><span class="lp-ic p">${ico('eye',17)}</span><span>Academic integrity checks</span></div>
      <div class="lp-fitem"><span class="lp-ic p">${ico('bars',17)}</span><span>Outcome and compliance reporting</span></div>
    </div>
    <p class="lp-note">One platform. One record per student. One set of numbers everybody works from.</p>
  </div>
</section>

<section class="lp-sec lp-bt" id="s-what">
  <div class="lp-in wide">
    <h2>Everything a department runs,<br><span class="lp-purp">joined up</span></h2>
    <p class="lp-sub">Teaching, practical work, assessment, placement preparation and accreditation stop being separate systems that never agree with each other.</p>
    <div class="lp-jgrid">
      <div class="lp-jcard"><span class="lp-ic b">${ico('book',18)}</span><h3>Teaching &amp; coursework</h3><ul><li>${ico('checkcircle',14)}<span>Course material, lessons and practical work in one place</span></li><li>${ico('checkcircle',14)}<span>Hands-on programming without anything to install</span></li><li>${ico('checkcircle',14)}<span>Live sessions where a class works together</span></li></ul></div>
      <div class="lp-jcard"><span class="lp-ic g">${ico('target',18)}</span><h3>Assessment</h3><ul><li>${ico('checkcircle',14)}<span>Internal assessment, practicals and projects, marked in one system</span></li><li>${ico('checkcircle',14)}<span>AI-assisted marking that a teacher always confirms</span></li><li>${ico('checkcircle',14)}<span>Rubrics published so a score can be explained</span></li></ul></div>
      <div class="lp-jcard"><span class="lp-ic o">${ico('bars',18)}</span><h3>Outcomes &amp; reporting</h3><ul><li>${ico('checkcircle',14)}<span>Outcome attainment computed from work students actually did</span></li><li>${ico('checkcircle',14)}<span>Course plans and evidence assembled as you teach</span></li><li>${ico('checkcircle',14)}<span>Reports ready when a review asks for them</span></li></ul></div>
      <div class="lp-jcard accent"><span class="lp-ic p">${ico('activity',18)}</span><h3>Career readiness</h3><ul><li>${ico('checkcircle',14)}<span>Practice that mirrors how students are actually recruited</span></li><li>${ico('checkcircle',14)}<span>A readiness picture per student, built up over years</span></li><li>${ico('checkcircle',14)}<span>Placement teams see where a cohort genuinely stands</span></li></ul></div>
    </div>
  </div>
</section>

<section class="lp-sec lp-bt" id="s-who">
  <div class="lp-in">
    <span class="lp-pill-p">Built for everyone</span>
    <h2>One platform, <span class="lp-purp">four points of view</span></h2>
    <p class="lp-sub">The same record, seen the way each role needs to see it.</p>
    <div class="lp-rtabs" role="tablist">${[['faculty','Faculty','book'],['students','Students','grad'],['placements','Placements','activity'],['leadership','Leadership','shield']].map(t=>`<button type="button" class="lp-rtab${rk===t[0]?' on':''}" data-r="${t[0]}" onclick="AUTH.role('${t[0]}')">${ico(t[2],15)}<span>${t[1]}</span></button>`).join('')}</div>
    <div class="lp-rcard" id="lpRoleCard">${ROLE_CARD(rk)}</div>
  </div>
</section>

<section class="lp-sec lp-bt" id="s-accr">
  <div class="lp-in">
    <span class="lp-pill-g">Outcome-based education</span>
    <h2>Built around outcomes, not bolted<br>on afterwards</h2>
    <p class="lp-sub">Course outcomes, their mapping to programme outcomes, and the attainment that follows are part of how a course is taught here — not a spreadsheet somebody assembles once a cycle from figures nobody can trace.</p>
    <div class="lp-agrid">
      <div class="lp-acard"><span class="lp-ic g">${ico('bars',17)}</span><h3>Attainment from real assessment</h3><p>Figures are computed from the marks students actually received, so a reviewer can follow any number back to its source.</p></div>
      <div class="lp-acard"><span class="lp-ic g">${ico('book',17)}</span><h3>Documentation as a by-product</h3><p>Course plans, mappings and justifications are written once, while teaching, and kept current from then on.</p></div>
      <div class="lp-acard"><span class="lp-ic g">${ico('eye',17)}</span><h3>Gaps shown, not hidden</h3><p>Where evidence is thin, the platform says so plainly. A report that overstates is worth less than one that is honest.</p></div>
    </div>
  </div>
</section>

<section class="lp-dark" id="s-trust">
  <div class="lp-in">
    <h2>Student data is not the<br>product</h2>
    <p class="lp-dsub">An institution’s academic record is among the most sensitive data it holds. It is treated that way.</p>
    <div class="lp-dgrid">
      <div class="lp-dcard"><span class="lp-dic n">${ico('boxes',17)}</span><h3>Hosted by you</h3><p>Runs on infrastructure your institution controls.</p></div>
      <div class="lp-dcard"><span class="lp-dic n">${ico('users',17)}</span><h3>Access by role</h3><p>People see what their role requires, and no more.</p></div>
      <div class="lp-dcard"><span class="lp-dic n">${ico('lock',17)}</span><h3>Every change recorded</h3><p>Who changed what, and when — including marks.</p></div>
      <div class="lp-dcard"><span class="lp-dic n">${ico('shield',17)}</span><h3>No selling of data</h3><p>Student data is never sold, shared or used to train anyone else’s models.</p></div>
    </div>
  </div>
</section>

<section class="lp-ctasec">
  <div class="lp-ctacard">
    <h2>See it against your own<br>curriculum</h2>
    <p>The most useful conversation starts with one of your courses. Bring a syllabus and we will walk through what this would look like for your department.</p>
    <div class="lp-checks">
      <span>${ico('check',14)} Hosted on your infrastructure</span>
      <span>${ico('check',14)} Outcome-based from the ground up</span>
      <span>${ico('check',14)} Your faculty stay in charge</span>
    </div>
    <div class="lp-hbt"><button type="button" class="lp-cta lg" onclick="AUTH.demo()">Request a walkthrough ${ico('arrowright',16)}</button><a class="lp-wbtn" href="#login">Sign in</a></div>
  </div>
</section>

<footer class="lp-foot">
  <div class="lp-fin">
    <div class="lp-fbrand">
      <a class="lp-flogo" href="#landing"><i>${brandIco(18)}</i><span>BMSCE LMS</span></a>
      <p>Teaching, assessment and accreditation for engineering departments — built so that AI carries the routine work and faculty keep the judgement.</p>
      <div class="lp-ftags"><span>Self-hosted</span><span>Outcome-based</span><span>NBA-aligned</span><span>Washington Accord</span></div>
    </div>
    <div class="lp-fcol"><h4>Platform</h4>${SECT.map(s=>`<a href="#landing" onclick="return AUTH.nav(event,'${s[0]}')">${s[1]}</a>`).join('')}</div>
    <div class="lp-fcol"><h4>Company</h4><a href="#landing" onclick="event.preventDefault();AUTH.demo()">Request a walkthrough</a><a href="#login">Sign in</a><a href="#landing" onclick="event.preventDefault();AUTH.demo()">Contact</a></div>
  </div>
  <div class="lp-fbot"><span>© 2027 B.M.S. College of Engineering. All rights reserved.</span><span class="lp-fmake"><i></i>Built by Aishman Intelligent Systems LLP — a BMSCE-incubated company</span></div>
</footer></div>`};

/* ---------- sign in ---------- */
P.login=()=>SHELL('login',`<form class="sgcard" novalidate onsubmit="AUTH.login(event)" aria-labelledby="auh"><div class="sgbody">
${HEAD('Sign in','Enter your email and password to access your workspace.')}
${FIELD({id:'em',label:'Email address',type:'email',ph:'name@institution.edu',ac:'username',max:120})}
${FIELD({id:'pw',label:'Password',type:'password',ph:'Enter your password',ac:'current-password',max:128,pw:1,aside:'<a class="sgfp" href="#forgot">Forgot password?</a>'})}
${BTN('Sign in')}
<div class="sgdiv"><span>Or continue with</span></div>
<div class="sgoauth"><button type="button" class="sgso" onclick="AUTH.oauth('Google')">${G_ICO}<span>Google</span></button><button type="button" class="sgso" onclick="AUTH.oauth('GitHub')">${GH_ICO}<span>GitHub</span></button></div>
</div><div class="sgfoot">${AUTH.publicSignupEnabled?`Don't have an account? <a class="sglink" href="#signup">Sign up</a>`:`Account registration is managed by the BMSCE LMS administrator.`}</div></form>`);

/* ---------- registration ---------- */
P.signup=()=>AUTH.publicSignupEnabled?SHELL('signup',`<form class="sgcard" novalidate onsubmit="AUTH.register(event)" aria-labelledby="auh"><div class="sgbody">
${HEAD('Create your account','Join BMSCE LMS and start your learning journey.')}
${FIELD({id:'nm',label:'Full name',type:'text',ph:'Your full name',ac:'name',max:80})}
${FIELD({id:'em',label:'Email address',type:'email',ph:'name@institution.edu',ac:'email',max:120})}
${FIELD({id:'pw',label:'Password',type:'password',ph:'Create a password',ac:'new-password',max:128,pw:1,hint:METER('pw')})}
${FIELD({id:'pw2',label:'Confirm password',type:'password',ph:'Re-enter your password',ac:'new-password',max:128,pw:1})}
${BTN('Create account')}
</div><div class="sgfoot">Already have an account? <a class="sglink" href="#login">Sign in</a></div></form>`):SHELL('signup',STATE('lock','err','Signup is disabled','Public registration is currently disabled by the administrator. Sign in with your assigned BMSCE email and password.',`<a class="sgbtn" href="#login">Back to sign in</a>`));

/* ---------- forgot password ---------- */
P.forgot=()=>{const sent=AUTH.sentTo;AUTH.sentTo=null;
 if(sent)return SHELL('forgot',STATE('mail','ok','Check your email',`If an account exists for <b>${esc(sent)}</b>, we’ve sent a link to reset your password. The link expires in 30 minutes and can be used once.`,
  `<a class="sgbtn" href="#login">Back to sign in</a>`,`Didn’t receive it? <button type="button" class="sglink" onclick="AUTH.retry()">Try again</button>`));
 return SHELL('forgot',`<form class="sgcard" novalidate onsubmit="AUTH.forgot(event)" aria-labelledby="auh"><div class="sgbody">
${HEAD('Reset your password','Enter your registered email address and we’ll help you reset your password.')}
${FIELD({id:'em',label:'Email address',type:'email',ph:'name@institution.edu',ac:'email',max:120})}
${BTN('Send reset link')}
</div><div class="sgfoot"><a class="sglink auback" href="#login">${ico('arrowleft',14)} Back to sign in</a></div></form>`)};

/* ---------- choose a new password (from emailed link) ---------- */
P.reset=()=>{
 const q=new URLSearchParams(location.hash.split('?')[1]||''),qt=q.get('token');
 if(qt){try{sessionStorage.setItem('lmsResetTok',qt)}catch(x){}AUTH.rt=qt;history.replaceState(null,'','#reset')}
 else if(!AUTH.rt){try{AUTH.rt=sessionStorage.getItem('lmsResetTok')||''}catch(x){}}
 const st=AUTH.resetState;AUTH.resetState=null;
 if(st==='done')return SHELL('reset',STATE('checkcircle','ok','Password updated','Your password has been changed and you’ve been signed out on all devices. Sign in with your new password to continue.',`<a class="sgbtn" href="#login">Sign in</a>`));
 if(st==='invalid'||!/^[a-f0-9]{64}$/.test(AUTH.rt))return SHELL('reset',STATE('warn','err','Link invalid or expired','This password reset link is invalid, has expired or has already been used. Request a new link to continue.',`<a class="sgbtn" href="#forgot">Request a new link</a>`,`<a class="sglink auback" href="#login">${ico('arrowleft',14)} Back to sign in</a>`));
 setTimeout(()=>AUTH.checkReset(),0);
 return SHELL('reset',`<form class="sgcard" novalidate onsubmit="AUTH.reset(event)" aria-labelledby="auh"><div class="sgbody">
${HEAD('Choose a new password','Create a new password for your BMSCE LMS account.')}
${FIELD({id:'pw',label:'New password',type:'password',ph:'Create a new password',ac:'new-password',max:128,pw:1,hint:METER('pw')})}
${FIELD({id:'pw2',label:'Confirm new password',type:'password',ph:'Re-enter your new password',ac:'new-password',max:128,pw:1})}
${BTN('Update password')}
</div><div class="sgfoot"><a class="sglink auback" href="#login">${ico('arrowleft',14)} Back to sign in</a></div></form>`)};

addEventListener('keydown',e=>{if(e.key==='Escape')AUTH.menu(false)});
addEventListener('hashchange',()=>AUTH.menu(false));
const old=P.profile;P.profile=()=>old()+`<div style="margin-top:14px"><button class="btn2" style="width:auto;padding:11px 22px" onclick="AUTH.out()">⎋ Sign out</button></div>`;
setTimeout(()=>AUTH.boot(),0);
})();
