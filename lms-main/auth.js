/* Landing page, email/password sign-in & registration, persistent session bootstrap, sign-out. */
(()=>{
const LOGO=`<span class="plogo"><i>${ico('codexml',18)}</i><span>BMSCE LMS</span></span>`;
const SECT=[['approach','Our approach','AI that assists. People who decide.',[['AI does the routine','Drafting, grading support and reminders are automated.'],['Faculty keep judgement','Every grade, flag and decision stays with a person.'],['One source of truth','Courses, assessments and evidence live together.']]],
['what','What it does','Everything a department needs, in one platform.',[['Teaching','Courses, lessons, quizzes and live sessions.'],['Assessment','Proctored contests, CIEs and coding problems.'],['Placement readiness','Skill analytics, aptitude and AI interviews.']]],
['who','Who it’s for','Built for the whole department.',[['Students','Practice, compete and track your readiness.'],['Faculty','Create, run and review assessments faster.'],['HoDs & admins','See outcomes across batches and sections.']]],
['accr','Accreditation','Evidence collected as you teach.',[['CO–PO attainment','Mapped automatically from assessments.'],['Reports','NBA / NAAC-ready exports.'],['Audit trail','Every change is recorded and traceable.']]],
['trust','Trust & security','Integrity by design.',[['Proctoring','Fullscreen, tab and paste monitoring.'],['Access control','Role-based permissions for every user.'],['Privacy','Student data stays within the institution.']]]];
const toast=m=>window.CT&&CT.toast(m);

window.api=async(method,url,body)=>{
  const t=TOK.get();
  const hdr={'Content-Type':'application/json',...(t&&t!=='cookie'?{Authorization:'Bearer '+t}:{})};
  try{
    const r=await fetch('/api'+url,{method,credentials:'same-origin',headers:hdr,body:body===undefined?undefined:JSON.stringify(body)});
    let d={};try{d=await r.json()}catch(e){}
    if(r.status===401&&t&&!url.startsWith('/auth/')&&url!=='/me'){
      try{sessionStorage.setItem('lmsNext',location.hash.slice(1))}catch(e){}
      TOK.clear();window.APP&&APP.clearOverview&&APP.clearOverview();window.CT&&CT.clear();location.hash='login';render();
    }
    return{ok:r.ok,status:r.status,data:d};
  }catch(e){
    return{ok:false,status:0,data:{error:'Cannot reach the server. Start it (see README) and open http://localhost:3000'}};
  }
};

window.AUTH={mode:'in',busy:false,booted:false,
 go(id){const e=document.getElementById('s-'+id);e&&e.scrollIntoView({behavior:'smooth'})},
 demo(){toast('Thanks! The BMSCE LMS team will reach out to schedule your walkthrough.')},
 eye(){const i=document.getElementById('pw'),b=document.getElementById('eye');i.type=i.type==='password'?'text':'password';b.textContent=i.type==='password'?'👁':'🙈'},
 swap(){AUTH.mode=AUTH.mode==='in'?'up':'in';render()},
 async boot(){
  if(AUTH.booted)return;AUTH.booted=true;
  const r=await api('GET','/me');
  if(r.ok&&r.data&&r.data.user){
    if(!TOK.get())TOK.set('cookie');
    try{localStorage.setItem('lmsUser',JSON.stringify(r.data.user))}catch(x){}
    if(window.APP&&APP.refreshOverview)await APP.refreshOverview();
    render();
  }else if(TOK.get()){
    TOK.clear();window.APP&&APP.clearOverview&&APP.clearOverview();window.CT&&CT.clear();
    if(!/^(landing|login)/.test((location.hash.slice(1)||'landing').split('?')[0]))location.hash='login';
    render();
  }
 },
 async login(e){
  e.preventDefault();if(AUTH.busy)return;
  const up=AUTH.mode==='up',em=document.getElementById('em').value.trim(),pw=document.getElementById('pw').value,nm=up?document.getElementById('nm').value.trim():'',er=document.getElementById('lerr'),bt=document.getElementById('sb');
  if(up&&!nm){er.textContent='Enter your full name.';return}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){er.textContent='Enter a valid email address.';return}
  if(!pw){er.textContent='Enter your password.';return}
  if(up&&pw.length<6){er.textContent='Password must be at least 6 characters.';return}
  er.textContent='';AUTH.busy=true;bt.textContent=up?'Creating account…':'Signing in…';
  const r=await api('POST',up?'/auth/register':'/auth/login',up?{name:nm,email:em,password:pw}:{email:em,password:pw});
  AUTH.busy=false;
  if(!r.ok){
    const e2=document.getElementById('lerr'),b2=document.getElementById('sb');
    if(e2)e2.textContent=r.data.error||'Something went wrong. Please try again.';
    if(b2)b2.textContent=up?'Create account':'Sign in';
    return;
  }
  TOK.set(r.data.token||'cookie');
  try{localStorage.setItem('lmsUser',JSON.stringify(r.data.user))}catch(x){}
  window.CT&&CT.clear();window.APP&&APP.clearOverview&&APP.clearOverview();
  AUTH.mode='in';
  let nx='';try{nx=sessionStorage.getItem('lmsNext')||'';sessionStorage.removeItem('lmsNext')}catch(x){}
  location.hash=nx&&!/^(landing|login)/.test(nx)?nx:'dashboard';
  render();
  if(window.APP&&APP.refreshOverview)APP.refreshOverview();
 },
 async out(){
  await api('POST','/auth/logout',{});
  TOK.clear();window.APP&&APP.clearOverview&&APP.clearOverview();window.CT&&CT.clear();
  location.hash='landing';render();
 }
};

P.landing=()=>{const au=TOK.get();return`<div class="land"><nav class="lnav">${LOGO}<div class="lmid">${SECT.map(s=>`<a onclick="AUTH.go('${s[0]}')">${s[1]}</a>`).join('')}</div>${au?'<a class="lsi" href="#contests">Contests</a>':'<a class="lsi" href="#login">Sign in</a>'}<button class="gbtn sm" onclick="${au?"location.hash='dashboard'":'AUTH.demo()'}">${au?'Go to Dashboard &nbsp;→':'Request a walkthrough &nbsp;→'}</button></nav>
<section class="hero2"><span class="aip">✨ AI that assists. People who decide.</span><h1>Teaching, assessment and accreditation in <span class="blu">one place</span></h1><p>A single platform for engineering departments — built so that AI carries the routine work, and your faculty keep every judgement that matters.</p><div class="hbt">${au?'<a class="gbtn" href="#dashboard" style="text-decoration:none">Open Dashboard &nbsp;→</a><a class="obtn" href="#contests">View Contests</a>':'<button class="gbtn" onclick="AUTH.demo()">Request a walkthrough &nbsp;→</button><a class="obtn" href="#login">Sign in</a>'}</div></section>
${SECT.map(s=>`<section class="lsec" id="s-${s[0]}"><h2>${s[1]}</h2><p class="mut">${s[2]}</p><div class="g3">${s[3].map(c=>`<div class="card"><b>${c[0]}</b><p class="mut" style="margin-top:8px">${c[1]}</p></div>`).join('')}</div></section>`).join('')}
<footer class="lfoot">© 2026 B.M.S. College of Engineering</footer></div>`};

P.login=()=>{const up=AUTH.mode==='up';return`<div class="lg"><div class="lgl"><form class="lcard" onsubmit="AUTH.login(event)"><h2>${up?'Create your student account':'Sign in'}</h2><p class="mut">${up?'Register with your email and password to track courses, quizzes, assignments, and XP.':'Enter your email and password to access your workspace.'}</p>
${up?'<label for="nm">Full name</label><input id="nm" class="li" type="text" placeholder="Your full name" autocomplete="name" maxlength="80">':''}<label for="em">Email address</label><input id="em" class="li" type="email" placeholder="name@bmsce.ac.in" autocomplete="username" maxlength="120">
<div class="row"><label for="pw">Password</label>${up?'<small class="mut">6+ characters</small>':`<a class="fp" onclick="CT.toast('Contact your department admin or change password from Profile after signing in')">Forgot password?</a>`}</div><div class="pwb"><input id="pw" class="li" type="password" placeholder="••••••••" autocomplete="${up?'new-password':'current-password'}"><span id="eye" onclick="AUTH.eye()">👁</span></div>
<div id="lerr" class="lerr"></div><button id="sb" class="sbtn" type="submit">${up?'Create account':'Sign in'}</button>
<p class="mut" style="text-align:center;margin-top:22px">${up?'Already have an account?':"Don't have an account?"} <a class="fp" style="color:var(--acc)" onclick="AUTH.swap()">${up?'Sign in':'Sign up'}</a></p></form></div>
<div class="lgr"><a href="#landing" style="text-decoration:none">${LOGO}</a><h1>Academic learning and coding practice, unified.</h1><p class="mut">Manage coursework, run programming assessments, and track academic outcomes for students and faculty in one workspace.</p>
${[[ico('book',20),'Structured coursework','Modules, lectures, assignments, and live sessions organized per cohort.'],[ico('code',20),'Verified coding assessments','Automated evaluation across algorithms, SQL, and lab exercises.'],[ico('target',20),'Outcome and readiness tracking','Gradebooks, CO attainment, and placement readiness analytics.']].map(f=>`<div class="fc"><span style="background:var(--card2);border:1px solid var(--bd);color:var(--acc)">${f[0]}</span><div><b>${f[1]}</b><div class="mut">${f[2]}</div></div></div>`).join('')}
<div class="row lft"><span>© 2026 B.M.S. College of Engineering</span><span>Terms &nbsp;&nbsp; Privacy</span></div></div></div>`};

const old=P.profile;P.profile=()=>old()+`<div style="margin-top:14px"><button class="btn2" style="width:auto;padding:11px 22px" onclick="AUTH.out()">⎋ Sign out</button></div>`;
setTimeout(()=>AUTH.boot(),0);
})();
