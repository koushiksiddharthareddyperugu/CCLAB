const TOK={get(){try{return localStorage.getItem('lmsToken')}catch(e){return window._tok||null}},set(v){window._tok=v;try{localStorage.setItem('lmsToken',v)}catch(e){}},clear(){window._tok=null;try{localStorage.removeItem('lmsToken');localStorage.removeItem('lmsUser')}catch(e){}}};
const escH=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const USER_OBJ=()=>{try{return JSON.parse(localStorage.getItem('lmsUser'))||{}}catch(e){return{}}};
const NAME=()=>USER_OBJ().name||'Student';
const EMAIL=()=>USER_OBJ().email||'';
const ROLE=()=>USER_OBJ().role||'student';
const ROLE_LABEL=()=>{const r=ROLE();return r==='admin'?'Admin':r==='faculty'?'Faculty':'Student'};
const AVATAR=()=>{const u=USER_OBJ(),p=u.profilePicture||u.avatarUrl||'';return typeof p==='string'&&(/^https?:\/\/\S+$/i.test(p)||/^data:image\//i.test(p))?p:''};
const INIT=()=>{
  const parts=NAME().trim().split(/\s+/).filter(Boolean);
  if(parts.length>=2)return(parts[0][0]+parts[parts.length-1][0]).toUpperCase();
  if(parts.length===1)return parts[0].slice(0,2).toUpperCase();
  return'U';
};
const AV_HTML=()=>{const av=AVATAR();return av?`<img class="hav-img" src="${escH(av)}" alt="" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode(INIT()||'U'))">`:escH(INIT())};
const KBD_KEY=/Mac|iPhone|iPad/.test(navigator.platform||'')?'⌘ K':'Ctrl K';

const TOP=[['dashboard','Dashboard','home']];
const NAV=[
  ["Academic",[["courses","My courses","book"],["join","Join course","userplus"],["assignments","Assignments","filecode"],["quizzes","Quizzes","clip"],["session","Join session","video"]]],
  ["Competitive",[["problems","Assigned problems","puzzle"],["contests","Contests","swords"],["submissions","My submissions","history"],["leaderboard","Leaderboard","trophy"],["skills","Skill analytics","line"],["coding","Coding analytics","bars"],["interviews","AI interviews","mic"]]],
  ["Career & placement",[["prs","My PRS","bars2"],["competency","Competency graph","network"],["studio","Career Studio","compass"],["psycho","Psychometric profile","brain"],["aptitude","Aptitude profile","gauge"],["projects","My projects","folder"],["company","Company prep","building"],["collab","Project collaboratory","puzzle"]]],
  ["Readiness arena",[["industry","Industry readiness","sparkles"],["verify","Verification lab","shieldcheck"],["arena","Coding arena","cpu"],["app","App arena","boxes"],["spec","Spec studio","filetext"],["design","Design round","network"],["security","Security & AI","shieldalert"]]]
];
const side=document.getElementById('side'),view=document.getElementById('view');
const head=(t,s)=>`<h1 class="ph">${t}</h1><p class="ps">${s}</p>`;
const SEL=(l,w)=>`<span class="sel" style="min-width:${w||116}px">${l}${ico('chevdown',14)}</span>`;
const stat=(t,v,f,i)=>`<div class="stat"><div class="srow"><div><div class="st">${t}</div><div class="sv">${v}</div></div><span class="sico">${i}</span></div><div class="sf">${f}</div></div>`;

let OV=null,OV_LOADING=false,OV_ERR=null,CRS_TAB='all',CRS_Q='',CRS_SORT='new',ASG_TAB='all',ASG_Q='',ASG_SORT='due',ASG_CRS='all',QZ_TYPE='all',QZ_PROG='all',QZ_PRS='all',QZ_CRS='all',QZ_SORT='default',PROF_TAB='general',ADMIN_USERS=null,ADMIN_SIGNUP_ENABLED=false,ADMIN_SEB=null,ADMIN_AUDIT=null,ADMIN_SEB_ERR=null;
let DASH_LSR_OPEN=(()=>{try{return localStorage.getItem('lmsDashLsr')!=='0'}catch(e){return true}})();
let WEEKLY_GOAL=(()=>{try{return localStorage.getItem('lmsWeeklyGoal')||'0'}catch(e){return'0'}})();
const ovErrCard=(msg)=>`<div class="card" style="text-align:center;padding:32px 24px"><b style="color:var(--err)">${escH(msg||'Could not load data')}</b><p class="mut" style="margin:8px 0 16px">Check your connection and try again.</p><button class="pbtn" onclick="APP.refreshOverview()">Retry</button></div>`;

const relTime=ms=>{
  if(!ms)return'';
  const s=Math.max(1,Math.floor((Date.now()-ms)/1000));
  if(s<60)return'just now';
  if(s<3600)return Math.floor(s/60)+'m ago';
  if(s<86400)return Math.floor(s/3600)+'h ago';
  return Math.floor(s/86400)+'d ago';
};
const fmtDate=ms=>ms?new Date(ms).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}):'No due date';
const ensureOv=()=>{if(!OV&&!OV_LOADING&&!OV_ERR&&TOK.get()&&window.api)APP.refreshOverview()};

const LVL=(b,i,a,e)=>[b&&`<em class="lv b">Beginner ${b}</em>`,i&&`<em class="lv i">Intermediate ${i}</em>`,a&&`<em class="lv a">Advanced ${a}</em>`,e&&`<em class="lv e">Expert ${e}</em>`].filter(Boolean).join('');
const topics=[["Basics & Math","Silver","Loops, number theory and simulation — the warm-up before data structures.","2/2",2,LVL(1,1),""],["Arrays","Bronze","Traversal, prefix sums, in-place tricks and matrix walks.","4/4",4,LVL(4),"Basics & Math"],["Hashing","Bronze","Maps and sets for O(1) lookups and frequency counting.","5/5",5,LVL(5),"Arrays"],["Two Pointers & Sliding Window","Bronze","Shrink O(n²) scans to a single pass over sorted or windowed data.","2/2",2,LVL(2),"Arrays, Sorting & Binary Search"],["Sorting & Binary Search","Silver","Order the data, then halve the search space.","3/3",3,LVL(2,1),"Arrays"],["Strings","Bronze","Parsing, matching and transforming text.","3/3",3,LVL(3),"Arrays, Hashing"],["Linked Lists","Silver","Pointer manipulation: reversal, cycles, merging.","11/11",11,LVL(10,1),"Basics & Math"],["Stacks & Queues","Silver","Monotonic stacks, next-greater problems and BFS-style queues.","24/24",24,LVL(19,5),"Arrays, Linked Lists"],["Bit Manipulation","Silver","Masks, XOR tricks and subset enumeration by bits.","2/2",2,LVL(1,1),"Basics & Math"],["Trees & BST","Platinum","Traversals, depth/diameter, BST invariants.","3/3",3,LVL(0,1,1,1),"Linked Lists"],["Greedy","Silver","Locally optimal choices that stay globally optimal.","9/9",9,LVL(8,1),"Sorting & Binary Search"],["Graphs","Platinum","BFS/DFS, shortest paths, topological order, union-find.","14/14",14,LVL(2,4,6,2),"Trees & BST, Stacks & Queues"],["Dynamic Programming","Platinum","Overlapping subproblems: 1-D, 2-D, knapsack and string DP.","4/4",4,LVL(1,1,1,1),"Arrays"],["Advanced Data Structures","Gold","Segment trees, Fenwick trees, sparse tables, sweep line.","1/1",1,LVL(0,0,1),"Trees & BST, Arrays"]];

function streakWidgetHTML(st){
  return`<div class="st-card"><div class="st-h">${ico('flame',19)} <b>Current streak</b></div><div class="st-c"><div class="st-n">${st.current}<span>day${st.current===1?'':'s'}</span></div><i class="st-f">${ico('flame',14)}</i></div><div class="days">${'SMTWTFS'.split('').map((d,i)=>`<span class="${st.weekDays&&st.weekDays[i]?'on':''}">${d}</span>`).join('')}</div><div class="st-fr">${ico('snow',14)}<span>Complete a lesson, quiz, assignment, or coding problem daily to maintain your streak.</span></div>
  <div class="st-ls"><div>Longest<b>${st.longest} day${st.longest===1?'':'s'}</b></div><div>Started<b>${escH(st.started)}</b></div></div></div>`;
}

function recentActivityHTML(recent){
  return`<div class="ra-card"><h2>${ico('activity',19)} Recent activity</h2><div class="ra-l">${recent.length?recent.map(a=>`<div class="ra-r"><span class="ra-ic ${a.kind==='score'?'bl':''}">${ico(a.kind==='score'?'checkcircle':'code',15)}</span><div class="ra-m"><b>${escH(a.title)}</b><div class="ra-s">${escH(a.subtitle)}</div>${a.scoreLabel?`<span class="ra-p">${escH(a.scoreLabel)}</span>`:''}</div><span class="ra-t">${relTime(a.at)}</span></div>`).join(''):`<div class="mut" style="padding:10px 0">No activity recorded yet — complete a course lesson, submit an assignment, or take a quiz.</div>`}</div></div>`;
}

function dashFmtDate(ms){
  if(!ms)return'';
  return new Date(ms).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
}
const XP_TIERS=[
  [1,'Novice',0,500],
  [2,'Apprentice',500,1000],
  [3,'Explorer',1000,2000],
  [4,'Builder',2000,3250],
  [5,'Solver',3250,4500],
  [6,'Engineer',4500,6000],
  [7,'Specialist',6000,7500],
  [8,'Architect',7500,12500],
  [9,'Master',12500,20000],
  [10,'Grandmaster',20000,30000]
];
function xpTierInfo(xp){
  const v=Math.max(0,Number(xp)||0);
  let t=XP_TIERS[XP_TIERS.length-1];
  for(const row of XP_TIERS){if(v<row[3]){t=row;break}}
  const span=Math.max(1,t[3]-t[2]);
  const pct=Math.max(0,Math.min(100,Math.round(((v-t[2])/span)*100)));
  return{lvl:t[0],name:t[1],min:t[2],max:t[3],rem:Math.max(0,t[3]-v),pct,xp:v};
}
function dashRecentHTML(recent){
  const items=(recent||[]).slice(0,5);
  return`<div class="dra-card"><h2>Recent activity</h2><div class="dra-l">${items.length?items.map(a=>`<div class="dra-r"><span class="dra-ic">${ico(a.kind==='score'?'checkcircle':'codexml',16)}</span><div class="dra-m"><b>${escH(a.title)}</b><div class="dra-s">${escH(a.subtitle||'')}</div></div><span class="dra-d">${escH(dashFmtDate(a.at))}</span></div>`).join(''):`<div class="mut" style="padding:18px 24px;border-top:1px solid var(--bd-subtle)">No activity recorded yet — complete a lesson, quiz, or coding problem.</div>`}</div></div>`;
}
function dashLsrHTML(ov){
  const xp=ov?ov.xp:0;
  const ti=xpTierInfo(xp);
  const st=(ov&&ov.streak)||{current:0,longest:0,started:'—',weekDays:[false,false,false,false,false,false,false],weekActions:0};
  const todayIdx=new Date().getDay();
  const board=((ov&&ov.xpLeaderboard&&ov.xpLeaderboard.top)||[]).slice(0,5);
  const earnedCnt=ov?(ov.achievements||[]).filter(a=>a.earned).length:0;
  const badgeSlots=[
    ['target','Skill Specialist','Rare','rare'],
    ['target','Skill Builder','Uncommon','uncommon'],
    ['compass','Skill Explorer','Common','common']
  ];
  const goal=parseInt(WEEKLY_GOAL,10)||0;
  const goalText=goal>0?`${Math.min(st.weekActions||0,goal)}/${goal} completed this week`:'Set a weekly solve target to earn bonus XP.';
  return`<section class="lsr-sec">
  <div class="lsr-head">
    <h2>Levels, streaks and rankings</h2>
    <button type="button" class="lsr-tg" onclick="APP.toggleDashLsr()"><span>${DASH_LSR_OPEN?'Hide':'Show'}</span>${ico(DASH_LSR_OPEN?'up':'chevdown',15)}</button>
  </div>
  ${DASH_LSR_OPEN?`<div class="lsr-grid">
    <div class="lsr-col">
      <div class="lsr-card lsr-lvl">
        <div class="lsr-lt">
          <div class="lsr-linfo">
            <span class="lsr-lic">${ico('staro',19)}</span>
            <div>
              <div class="lsr-lrow"><b>Level ${ti.lvl}</b><span class="lsr-tier">${escH(ti.name)}</span></div>
              <div class="lsr-lsub">${ti.rem.toLocaleString()} XP to Level ${ti.lvl+1}</div>
            </div>
          </div>
          <b class="lsr-xp">${ti.xp.toLocaleString()} XP</b>
        </div>
        <div class="lsr-bar"><i style="width:${ti.pct}%"></i></div>
        <div class="lsr-minmax"><span>${ti.min.toLocaleString()} XP</span><span>${ti.max.toLocaleString()} XP</span></div>
      </div>
      <div class="lsr-card lsr-week">
        <div class="lsr-ch"><b>This week</b><span>Longest streak: ${st.longest} day${st.longest===1?'':'s'}</span></div>
        <div class="lsr-days">${'SMTWTFS'.split('').map((d,i)=>`<span class="${st.weekDays&&st.weekDays[i]?'on':''}${i===todayIdx?' today':''}">${d}</span>`).join('')}</div>
        <div class="lsr-leg"><span><i class="dot p"></i>Practised</span><span><i class="dot f"></i>Freeze used</span><span><i class="dot t"></i>Today</span></div>
        <p class="lsr-hint">${st.current>0?`You're on a ${st.current}-day streak — keep it going!`:'Solve one problem today to start a new streak.'}</p>
        <div class="lsr-goal">
          <div class="lsr-grow">
            <b>Weekly target</b>
            <span class="lsr-gright">${ico('target',15)}<select class="lsr-gsel" aria-label="Weekly target" onchange="APP.setWeeklyGoal(this.value)"><option value="0"${goal===0?' selected':''}>No weekly goal</option><option value="3"${goal===3?' selected':''}>3 problems / week</option><option value="5"${goal===5?' selected':''}>5 problems / week</option><option value="10"${goal===10?' selected':''}>10 problems / week</option></select></span>
          </div>
          <p class="lsr-gsub">${escH(goalText)}</p>
        </div>
      </div>
    </div>
    <div class="lsr-col">
      <div class="lsr-card lsr-daily">
        <div class="lsr-ch"><span class="lsr-dt">${ico('target',16)}<b>Daily practice</b></span><span class="lsr-dxp">+100 XP</span></div>
        <div class="lsr-dtitle">Editor Bracket Validator</div>
        <span class="lsr-diff">Advanced</span>
        <button type="button" class="lsr-solve" onclick="location.hash='problems'">Solve now</button>
      </div>
      <div class="lsr-card lsr-badges">
        <div class="lsr-ch"><span class="lsr-dt">${ico('award',16)}<b>Recent badges</b></span><a href="#profile" onclick="event.preventDefault();APP.openBadges()">View all (${Math.max(3,earnedCnt)})</a></div>
        <div class="lsr-bgrid">${badgeSlots.map(b=>`<div class="lsr-btile" onclick="APP.openBadges()"><span class="lsr-bic ${b[3]}">${ico(b[0],16)}</span><b title="${escH(b[1])}">${escH(b[1])}</b><span>${escH(b[2])}</span></div>`).join('')}</div>
      </div>
    </div>
    <div class="lsr-card lsr-board">
      <div class="lsr-ch"><b>XP leaderboard</b><a href="#leaderboard">Full board</a></div>
      <div class="lsr-blist">${board.length?board.map((r,i)=>{const ovInit=({'Jayanth M M':'JM','Kavya':'KS','Vishwas':'VN','Bhavana K':'BS','Aryan SV':'AV'})[r.name]||r.init;return`<div class="lsr-brow${r.you?' you':''}"><span class="lsr-rk">${i+1}</span><span class="lsr-av">${escH(ovInit)}</span><span class="lsr-nm" title="${escH(r.name)}">${escH(r.name)}</span><b class="lsr-bxp">${r.xp.toLocaleString()} XP</b></div>`}).join(''):'<div class="mut" style="padding:12px 0">Loading rankings…</div>'}</div>
    </div>
  </div>`:''}
</section>`;
}

const P={
dashboard:()=>{
  ensureOv();
  const ov=OV;
  const crs=ov?ov.courses:[];
  const myCrs=crs.filter(c=>c.enrolled);
  const asgs=ov?(ov.assignments||[]):[];
  const enrAsgs=asgs.filter(a=>a.enrolled);
  const pendingCnt=enrAsgs.filter(a=>!a.mySubmission).length;
  const submittedCnt=enrAsgs.filter(a=>a.mySubmission).length;
  const overdueCnt=enrAsgs.filter(a=>!a.mySubmission&&a.dueAt&&a.dueAt<Date.now()).length;

  const hr=new Date().getHours(),greet=hr<12?'Good morning':hr<17?'Good afternoon':'Good evening';
  const asgVal=enrAsgs.length===0?'None yet':pendingCnt===0?`${submittedCnt}/${enrAsgs.length}`:`${pendingCnt}`;
  const asgSub=enrAsgs.length===0?'Nothing has been assigned in your courses':pendingCnt===0?'All coursework submitted':`${pendingCnt} assignment${pendingCnt===1?'':'s'} in progress`;

  const quickActions=[
    ['book','Browse courses','Explore new subjects','courses'],
    ['codexml','Practice problems','Sharpen your skills','problems'],
    ['trophy','Contests','Compete and rank up','contests'],
    ['clip','Quizzes','Test your knowledge','quizzes'],
    ['line','Skill analytics','Track your growth','skills'],
    ['mic','AI interviews','Mock interview rounds','interviews'],
    ['filecode','Assignments','See what\'s due','assignments']
  ];

  return`<h1 class="h1">${greet}, ${escH(NAME())}</h1><p class="sub16">Pick up where you left off or review your upcoming coursework.</p>
<div class="status-ban" style="cursor:${pendingCnt?'pointer':'default'}" ${pendingCnt?`onclick="location.hash='assignments'"`:''}>
  <span style="color:${overdueCnt?'var(--warn)':'var(--ok)'};display:inline-flex;flex-shrink:0">${ico(overdueCnt?'clock':'checkcircle',18)}</span>
  <div style="line-height:1.45"><b>${overdueCnt?`${overdueCnt} overdue assignment${overdueCnt===1?'':'s'}.`:'All caught up.'}</b> <span class="ban-sub">${overdueCnt?'Open Assignments to submit your work.':pendingCnt?`${pendingCnt} upcoming assignment${pendingCnt===1?'':'s'} open in your courses.`:'No upcoming or overdue coursework right now.'}</span></div>
</div>
<div class="dash-stats">
  ${stat('Courses',String(myCrs.length),'Courses in progress',ico('book',19))}
  ${stat('Assignments',asgVal,asgSub,ico('target',19))}
</div>
<div class="dcols">
  <div class="dleft">
    <div class="dc-card">
      <div class="dc-h"><b>My courses</b><a class="dc-va" href="#courses">View all</a></div>
      ${myCrs.length?myCrs.map(c=>`<div class="dc-it" onclick="APP.openCourse(${c.id})" style="cursor:pointer"><div class="dc-ic">${escH(c.code)}</div><div class="dc-tx"><div class="dc-t1"><b>${escH(c.title)}</b></div><div class="dc-t2">${escH(c.author)} · ${escH(c.lessonsLabel)}</div><div class="dc-t4">${escH(c.note)}</div></div><div class="dc-rt"><div class="dc-bar"><i style="width:${c.pct}%"></i></div><span class="dc-pct">${c.pct}%</span><span class="dc-chv">${ico('chevright',15)}</span></div></div>`).join(''):`<div class="mut" style="padding:20px 24px;border-top:1px solid var(--bd-subtle)">No enrolled courses yet. <a href="#courses" style="color:var(--acc);font-weight:500">Browse courses</a> or <a href="#join" style="color:var(--acc);font-weight:500">join with a class code</a>.</div>`}
    </div>
    ${dashRecentHTML(ov?ov.recentActivity:[])}
  </div>
  <div class="qa-card">
    <b>Quick actions</b>
    ${quickActions.map(q=>`<a href="#${q[3]}" class="qa-item"><span class="qa-ic">${ico(q[0],18)}</span><span class="qa-tx"><b>${q[1]}</b><span>${q[2]}</span></span><span class="qa-chv">${ico('chevright',15)}</span></a>`).join('')}
  </div>
</div>
${dashLsrHTML(ov)}`;
},

courses:()=>{
  ensureOv();
  if(!OV)return head('My courses','Browse and enroll in courses to start learning')+(OV_ERR?ovErrCard(OV_ERR):'<div class="card mut">Loading courses…</div>');
  const isStaff=ROLE()==='faculty'||ROLE()==='admin';
  const list=OV.courses.filter(c=>(CRS_TAB==='all'||c.enrolled)&&(!CRS_Q||c.title.toLowerCase().includes(CRS_Q.toLowerCase())||c.tag.toLowerCase().includes(CRS_Q.toLowerCase())||c.code.toLowerCase().includes(CRS_Q.toLowerCase())));
  if(CRS_SORT==='xp')list.sort((a,b)=>b.xpReward-a.xpReward);
  return`<div class="row" style="align-items:flex-start;margin-bottom:4px;flex-wrap:wrap;gap:12px"><div>${head('My courses','Browse courses, complete lessons, and track your progress')}</div>${isStaff?`<button class="pbtn" onclick="APP.createCourseModal()">+ Create course</button>`:''}</div>
<div class="ctabs"><span class="${CRS_TAB==='all'?'on':''}" onclick="APP.crsTab('all')">${ico('book',16)}All courses (${OV.courses.length})</span><span class="${CRS_TAB==='my'?'on':''}" onclick="APP.crsTab('my')">${ico('grad',16)}Enrolled (${OV.courses.filter(c=>c.enrolled).length})</span></div>
<div class="row" style="margin-bottom:22px;align-items:center;gap:12px;flex-wrap:wrap"><div class="sbx big" style="width:min(420px,100%)">${ico('search',16)}<input class="sinp" value="${escH(CRS_Q)}" placeholder="Search courses..." oninput="APP.crsQ(this.value)"></div><select class="sel big" style="width:164px" onchange="APP.crsSort(this.value)"><option value="new" ${CRS_SORT==='new'?'selected':''}>Default order</option><option value="xp" ${CRS_SORT==='xp'?'selected':''}>Highest XP</option></select></div>
<div class="kgrid">${list.length?list.map(c=>`<div class="kcard"><div class="kth"><span class="kdone ${c.status==='Completed'?'':'prog'}">${ico(c.status==='Completed'?'checkcircle':c.enrolled?'play':'userplus',13)}${escH(c.status)}</span><span class="kxp">${ico('staro',13)}${escH(c.xpLabel)}</span><span class="kbook">${ico('book',42)}</span></div><div class="kbd">${c.tag?`<span class="kchip">${escH(c.tag)}</span>`:''}<h3>${escH(c.title)}</h3>${c.description?`<p>${escH(c.description)}</p>`:''}${c.enrolled?`<div class="kprog"><div class="row"><span>Progress (${c.doneCount}/${c.lessonCount})</span><b>${c.pct}%</b></div><div class="kbar"><i style="width:${c.pct}%"></i></div></div>`:`<p class="mut" style="margin-top:8px">Class code: <b style="color:var(--tx)">${escH(c.joinCode)}</b></p>`}<div style="margin:14px 0 12px">${c.enrolled?`<button class="cc-b" style="margin-top:0" onclick="APP.openCourse(${c.id})">${c.pct>=100?'Review lessons':'Open lessons'}</button>`:`<button class="pbtn" style="width:100%" onclick="APP.enrollCourse(${c.id})">Enroll in course (+25 XP)</button>`}</div><div class="kau"><span class="kav">${escH(c.init)}</span><span>${escH(c.author)}</span><span class="kst">${ico('book',14)}${c.lessonCount} ${ico('users',14)}${c.students}</span></div></div></div>`).join(''):'<div class="card mut" style="grid-column:1/-1;text-align:center">No courses match your search.</div>'}</div>`;
},

join:()=>`<div class="jc"><div class="jc-i">${ico('book',22)}</div><h2>Join a course</h2><p class="jc-s">Enter the class code provided by your instructor (e.g., <b>BMSENV</b>, <b>BMSCCO</b>, <b>BMSPRS</b>)</p><label for="jcode">Class code</label><input id="jcode" class="li" style="text-align:center;letter-spacing:.12em;text-transform:uppercase" maxlength="10" placeholder="Enter class code" onkeydown="if(event.key==='Enter')APP.joinCourse()"><button class="btn" style="margin-top:14px" onclick="APP.joinCourse()">Continue</button><p class="jc-f">Ask your instructor for the class code · Codes are case-insensitive</p></div>`,

assignments:()=>{
  ensureOv();
  const isStaff=ROLE()==='faculty'||ROLE()==='admin';
  if(!OV)return head('Assignments','Everything due across your courses, soonest first. Open one to read it and submit.')+(OV_ERR?ovErrCard(OV_ERR):'<div class="card mut">Loading assignments…</div>');
  const allAsg=OV.assignments||[];
  let list=allAsg.filter(a=>{
    const s=a.mySubmission;
    if(ASG_TAB==='pending'&&s)return false;
    if(ASG_TAB==='submitted'&&!s)return false;
    if(ASG_TAB==='graded'&&!(s&&s.grade!=null))return false;
    if(ASG_CRS!=='all'&&a.courseCode!==ASG_CRS)return false;
    if(ASG_Q){
      const q=ASG_Q.toLowerCase();
      if(!a.title.toLowerCase().includes(q)&&!a.courseTitle.toLowerCase().includes(q)&&!a.courseCode.toLowerCase().includes(q))return false;
    }
    return true;
  });
  if(ASG_SORT==='pts')list=[...list].sort((a,b)=>b.maxPoints-a.maxPoints);
  const crsOpts=[...new Set((OV.courses||[]).map(c=>c.code))];
  const emptySvg='<svg width="86" height="62" viewBox="0 0 86 62" fill="none" aria-hidden="true" style="margin:0 auto;display:block"><ellipse cx="43" cy="56" rx="30" ry="4" fill="var(--card2)"/><rect x="19" y="40" width="48" height="12" rx="3" fill="var(--bd-subtle)"/><rect x="23" y="43" width="16" height="2" rx="1" fill="var(--bd)"/><rect x="22" y="27" width="42" height="11" rx="3" fill="var(--card2)" stroke="var(--bd-subtle)"/><rect x="27" y="16" width="32" height="10" rx="2.5" fill="var(--bd-subtle)"/><path d="M43 5L58 11L43 17L28 11L43 5Z" fill="var(--bd)"/><path d="M54 12.5V19" stroke="var(--bd)" stroke-width="1.6" stroke-linecap="round"/></svg>';

  return`<div class="row" style="align-items:flex-start;margin-bottom:2px;flex-wrap:wrap;gap:12px"><div>${head('Assignments','Everything due across your courses, soonest first. Open one to read it and submit.')}</div>${isStaff?`<button class="pbtn" onclick="APP.createAssignmentModal()">+ New assignment</button>`:''}</div>
<div class="row" style="margin-bottom:12px;align-items:center;gap:12px;flex-wrap:wrap"><div class="sbx big" style="width:min(448px,100%)">${ico('search',16)}<input id="asgq" class="sinp" value="${escH(ASG_Q)}" placeholder="Search assignments..." oninput="APP.asgFilter('q',this.value)"></div><div class="rsel"><span class="mut14">${list.length} result${list.length===1?'':'s'}</span><select class="sel big" style="width:162px" onchange="APP.asgFilter('sort',this.value)"><option value="due" ${ASG_SORT==='due'?'selected':''}>Due soonest</option><option value="pts" ${ASG_SORT==='pts'?'selected':''}>Highest points</option></select></div></div>
<div class="frow">${ico('sliders',16)}<select class="sel" onchange="APP.asgFilter('type',this.value)"><option value="all">Type</option><option value="assignment">Assignment</option></select><select class="sel" onchange="APP.asgFilter('diff',this.value)"><option value="all">Difficulty</option><option value="std">Standard</option></select><select class="sel" onchange="APP.asgFilter('tab',this.value)"><option value="all" ${ASG_TAB==='all'?'selected':''}>Progress</option><option value="pending" ${ASG_TAB==='pending'?'selected':''}>Pending</option><option value="submitted" ${ASG_TAB==='submitted'?'selected':''}>Submitted</option><option value="graded" ${ASG_TAB==='graded'?'selected':''}>Graded</option></select><select class="sel" onchange="APP.asgFilter('crs',this.value)"><option value="all" ${ASG_CRS==='all'?'selected':''}>Course</option>${crsOpts.map(c=>`<option value="${escH(c)}" ${ASG_CRS===c?'selected':''}>${escH(c)}</option>`).join('')}</select></div>
${list.length?list.map(a=>{
  const s=a.mySubmission;
  const stChip=s?(s.grade!=null?`<span class="qp">${ico('checkcircle',12)} Graded · ${s.grade}/${a.maxPoints}</span>`:`<span class="qp">${ico('checkcircle',12)} Submitted</span>`):`<span class="qp ns">${ico('clock',12)} Pending</span>`;
  return`<div class="card"><div class="row" style="align-items:flex-start;gap:12px;flex-wrap:wrap"><div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="chip">${escH(a.courseCode)}</span><h3 style="font-size:17.5px">${escH(a.title)}</h3></div><div class="mut" style="margin-top:5px">${escH(a.courseTitle)} · Due ${fmtDate(a.dueAt)} · ${a.maxPoints} points · 75 XP</div></div><div>${stChip}</div></div>
  ${a.description?`<p class="mut" style="margin:12px 0 0;font-size:14px;line-height:1.55">${escH(a.description)}</p>`:''}
  ${s?`<div style="background:var(--card2);border:1px solid var(--bd-subtle);border-radius:12px;margin-top:14px;padding:13px 15px"><div class="row"><small class="mut">Submitted ${relTime(s.updatedAt)}</small>${s.grade!=null?`<b style="color:var(--ok);font-size:13.5px">Score: ${s.grade} / ${a.maxPoints}</b>`:'<small class="mut">Awaiting instructor review</small>'}</div><pre class="pre" style="margin-top:8px;max-height:140px;overflow:auto;background:var(--card)">${escH(s.content)}</pre>${s.feedback?`<div style="margin-top:8px;font-size:13.5px"><b>Feedback:</b> <span class="mut">${escH(s.feedback)}</span></div>`:''}</div>`:''}
  <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap"><button class="${s?'vbtn':'pbtn'}" onclick="APP.openAssignmentModal(${a.id})">${s?'Update submission':'Submit assignment'}</button>${isStaff?`<button class="vbtn" onclick="APP.reviewSubmissionsModal(${a.id})">Review submissions (${(a.submissions||[]).length})</button>`:''}</div></div>`;
}).join(''):`<div class="empty-asg">${emptySvg}<h3>No assignments yet</h3><p>${allAsg.length?'No assignments match your active filters.':'Assignments appear here once you join a course that has them.'}</p><button class="pbtn" onclick="location.hash='courses'">Browse courses</button></div>`}`;
},

quizzes:()=>{
  ensureOv();
  if(!OV)return head('Quizzes','Test your knowledge across your enrolled courses')+(OV_ERR?ovErrCard(OV_ERR):'<div class="card mut">Loading quizzes…</div>');
  const qList=OV.quizzes||[];
  const qq=(window.QZ_Q||'').toLowerCase();
  let vis=qList.filter(q=>{
    if(qq&&!q.title.toLowerCase().includes(qq)&&!q.subject.toLowerCase().includes(qq)&&!q.description.toLowerCase().includes(qq))return false;
    if(QZ_TYPE!=='all'&&q.kind!==QZ_TYPE)return false;
    if(QZ_PROG!=='all'&&q.attemptStatus!==QZ_PROG)return false;
    if(QZ_PRS==='prs'&&!q.subject.toLowerCase().includes('placement'))return false;
    if(QZ_PRS==='course'&&q.subject.toLowerCase().includes('placement'))return false;
    if(QZ_CRS!=='all'&&!q.subject.toLowerCase().includes(QZ_CRS))return false;
    return true;
  });
  if(QZ_SORT==='title')vis=[...vis].sort((a,b)=>a.title.localeCompare(b.title));
  else if(QZ_SORT==='questions')vis=[...vis].sort((a,b)=>b.questionCount-a.questionCount);

  return`${head('Quizzes','Test your knowledge across your enrolled courses')}
<div class="row" style="margin-bottom:12px;flex-wrap:wrap;gap:12px"><div class="sbx big" style="width:min(448px,100%)">${ico('search',16)}<input id="qzq" class="sinp" value="${escH(window.QZ_Q||'')}" placeholder="Search quizzes..." oninput="window.QZ_Q=this.value;render();setTimeout(()=>{const i=document.getElementById('qzq');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}},0)"></div><div class="rsel"><span class="mut14">${vis.length} result${vis.length===1?'':'s'}</span><select class="sel big" style="width:156px" onchange="APP.qzFilter('sort',this.value)"><option value="default" ${QZ_SORT==='default'?'selected':''}>Sort by</option><option value="title" ${QZ_SORT==='title'?'selected':''}>Title (A–Z)</option><option value="questions" ${QZ_SORT==='questions'?'selected':''}>Most questions</option></select></div></div>
<div class="frow">${ico('sliders',16)}<select class="sel" onchange="APP.qzFilter('type',this.value)"><option value="all" ${QZ_TYPE==='all'?'selected':''}>Type</option><option value="Graded" ${QZ_TYPE==='Graded'?'selected':''}>Graded</option><option value="Practice" ${QZ_TYPE==='Practice'?'selected':''}>Practice</option></select><select class="sel" onchange="APP.qzFilter('prog',this.value)"><option value="all" ${QZ_PROG==='all'?'selected':''}>Progress</option><option value="not_started" ${QZ_PROG==='not_started'?'selected':''}>Not started</option><option value="pending_review" ${QZ_PROG==='pending_review'?'selected':''}>Awaiting results</option><option value="submitted" ${QZ_PROG==='submitted'?'selected':''}>Passed</option></select><select class="sel" onchange="APP.qzFilter('prs',this.value)"><option value="all" ${QZ_PRS==='all'?'selected':''}>PRS Activity</option><option value="prs" ${QZ_PRS==='prs'?'selected':''}>PRS Battery</option><option value="course" ${QZ_PRS==='course'?'selected':''}>Course Quizzes</option></select><select class="sel" onchange="APP.qzFilter('crs',this.value)"><option value="all" ${QZ_CRS==='all'?'selected':''}>Course</option><option value="competitive coding" ${QZ_CRS==='competitive coding'?'selected':''}>Competitive Coding</option><option value="environmental studies" ${QZ_CRS==='environmental studies'?'selected':''}>Environmental Studies</option><option value="placement readiness" ${QZ_CRS==='placement readiness'?'selected':''}>Placement Readiness</option></select></div>
<div class="cgrid">${vis.map(q=>{
  const isContest=Boolean(q.contestId);
  const done=q.attemptStatus==='submitted';
  const pendingRev=q.attemptStatus==='pending_review';
  const inProg=q.attemptStatus==='in_progress';
  const badge=done
    ?`<span class="qp">${ico('checkcircle',12)} ${q.passed?'Passed':'Completed'}</span>`
    :pendingRev
      ?`<span class="qp aw">${ico('eyeoff',12)} Awaiting results</span>`
      :inProg
        ?`<span class="qp aw">${ico('clock',12)} In progress</span>`
        :`<span class="qp ns">${ico('clip',12)} Not started</span>`;
  const scoreLine=done
    ?`<div class="qz-sc"><b class="qz-sc-g">Score ${q.score} (${q.scorePct}%)</b>${q.passPct?`<span class="qz-sc-p"> · Pass ${q.passPct}%</span>`:''}</div>`
    :'';
  let btn='';
  const sch=q.scheduleState||{};
  const upcoming=isContest&&sch.phase==='upcoming';
  const ended=isContest&&sch.phase==='ended'&&!done;
  const startTxt=sch.startsLabel?sch.startsLabel.replace(/^.*,\s*/,''):'Scheduled';
  if(pendingRev){
    btn=`<button class="cc-b" onclick="APP.reviewQuiz('${escH(q.title).replace(/'/g,'')}',0,${q.passPct||60},'await','${escH(q.id)}','${escH(q.kind)}')">Review answers</button>`;
  }else if(done){
    btn=isContest
      ?`<a class="cc-b" href="#contest/${escH(q.contestId)}">Review answers</a>`
      :`<button class="cc-b" onclick="APP.reviewQuiz('${escH(q.title).replace(/'/g,'')}',${q.scorePct||0},${q.passPct||70},'done','${escH(q.id)}','${escH(q.kind)}')">Review answers</button>`;
  }else if(upcoming){
    btn=`<button class="qz-start" disabled style="opacity:.6;cursor:not-allowed">Opens ${escH(startTxt)}</button>`;
  }else if(ended){
    btn=`<a class="cc-b" href="#contest/${escH(q.contestId)}">Examination Ended</a>`;
  }else if(isContest){
    btn=`<button class="qz-start" onclick="CT.enter('${escH(q.contestId)}')">${inProg?'Resume quiz':'Start quiz'}</button>`;
  }else{
    btn=`<button class="qz-start" onclick="Quiz.startStandalone('${escH(q.id)}')">${inProg?'Resume quiz':'Start quiz'}</button>`;
  }
  const schLine=isContest&&sch.startsLabel?`<div class="cc-st" style="margin-top:8px"><span>${ico('calendar',13)}${escH(sch.startsLabel)}${sch.endsLabel?' – '+escH(sch.endsLabel.replace(/^.*,\s*/,'')):''}</span></div>`:'';
  return`<div class="ccard qc"><div class="qh"><div class="qt-col"><b title="${escH(q.title)}">${escH(q.title)}</b><p class="cc-s" title="${escH(q.subject)}">${escH(q.subject)}</p></div><span class="qb">${badge}<span class="cc-c">${escH(q.kind)}</span></span></div>${q.description?`<p class="cc-d qd">${escH(q.description)}</p>`:''}<div class="cc-st"><span>${ico('clip',13)}${q.questionCount} questions</span>${q.timeLimitMin?`<span>${ico('clock',13)}${q.timeLimitMin} min</span>`:''}${!q.closedLabel?`<span>${ico('trophy',13)}${q.xpReward} XP</span>`:''}</div>${schLine}${q.closedLabel?`<div class="cc-st" style="margin-top:8px"><span>${ico('clock',13)}${escH(q.closedLabel)}</span><span>${ico('trophy',13)}${q.xpReward} XP</span></div>`:''}<div style="margin-top:8px"><span class="seb-chip">${ico('lock',11)} SEB Required</span></div>${scoreLine}<div class="qc-bot">${btn}</div></div>`;
}).join('')}</div>`;
},
quiz:()=>'<div id="arena" class="a2 qz-arena"></div>',

session:()=>`<div class="js"><div class="js-i">${ico('video',28)}</div><h1>Join live session</h1><p>Enter the room code provided by your instructor</p><div class="js-c"><label for="rcode">Room code</label><div class="js-r"><input id="rcode" class="li" style="letter-spacing:.08em" placeholder="e.g., ABC12345"><button class="pbtn" style="height:44px;padding:0 22px;white-space:nowrap" onclick="APP.joinSession()">Join room</button></div></div></div>`,

problems:()=>{
  ensureOv();
  const ov=OV,xp=ov?ov.xp:0,lvl=ov?ov.level:1,nextXp=ov?ov.nextLevelXp:1000;
  const st=ov?ov.streak:{current:0,longest:0,started:'—',weekDays:[false,false,false,false,false,false,false],weekActions:0};
  const earnedBadges=ov?(ov.achievements||[]).filter(a=>a.earned):[];
  const solved=ov?ov.codingSummary.problemsSolved:0;
  return`${head('Assigned problems','Structured algorithmic practice modules and daily habit tracking')}
<div class="pb"><div class="pb-l"><b>Keep practicing, ${escH(NAME())}</b><span>Solve contest problems and complete quizzes to grow your mastery.</span></div>
<div class="pb-t"><span class="pb-ic">${ico('flame',18)}</span><div><b>${st.current}-day streak</b><small>Tracked daily</small></div></div>
<div class="pb-t pb-lv"><div class="row"><b>${ico('staro',13)} Level ${lvl}</b><b>${xp.toLocaleString()} XP</b></div><div class="pb-bar" style="margin:6px 0 4px"><i style="width:${Math.min(100,Math.round(((xp%1000)/1000)*100))}%"></i></div><small>${Math.max(0,nextXp-xp).toLocaleString()} XP to Level ${lvl+1}</small></div>
<div class="pb-t"><span class="pb-ring">${ico('target',16)}</span><div><b>${st.weekActions} this week</b><small>${solved} contest problems AC</small></div></div></div>
<div class="pgrid"><div>
<h3 class="yp">Topic catalogue <small>${topics.length} modules</small></h3>
${topics.map(t=>`<div class="topic" onclick="location.hash='contests'" style="cursor:pointer"><div class="ck">${ico('codexml',18)}</div><div class="tpm"><div><b>${t[0]}</b><span class="tier ${t[1]}">${t[1]}</span><span class="cnt">${t[4]} problems</span>${t[5]}</div><div class="tpd">${t[2]}</div>${t[6]?`<div class="tpb">${ico('link',12)} Builds on ${t[6]}</div>`:''}</div><span class="tpr">${ico('chevright',16)}</span></div>`).join('')}</div>
<div>
  ${streakWidgetHTML(st)}
  <div class="pcard pbd"><div class="row"><b class="pk">${ico('award',17)} Earned badges</b><span class="mut">${earnedBadges.length} unlocked</span></div><div style="display:flex;flex-direction:column;gap:10px;margin-top:12px">${earnedBadges.length?earnedBadges.map(b=>`<div class="row" style="justify-content:flex-start;gap:10px"><span style="color:var(--acc)">${ico(b.icon||'award',18)}</span><div><b style="font-size:13.5px">${escH(b.title)}</b><div class="mut" style="font-size:12px">${escH(b.description)}</div></div></div>`).join(''):'<span class="mut">Complete lessons or quizzes to earn badges.</span>'}</div></div>
</div></div>`;
},

contests:()=>head('Contests','Compete in coding contests in real-time with leaderboards')+`<div class="card mut">Loading contests…</div>`,
submissions:()=>head('My submissions','Every problem you have attempted')+`<div class="card mut">Loading submissions…</div>`,

leaderboard:()=>{
  ensureOv();
  const ov=OV;
  const board=(ov&&ov.xpLeaderboard)||{top:[],me:{rank:1,xp:0},totalUsers:1};
  const xp=ov?ov.xp:0;
  const tier=xp>=5000?'GOLD':xp>=1500?'SILVER':'BRONZE';
  const compPts=Math.min(200,(ov?ov.codingSummary.problemsSolved:0)*50);
  const acadPts=Math.min(250,(ov?ov.quizzesSummary.completed:0)*30+(ov?ov.assignmentsSummary.submitted:0)*40);
  const consPts=Math.min(150,(ov?ov.streak.longest:0)*25);
  const achPts=(ov?(ov.achievements||[]).filter(a=>a.earned).length:0)*20;
  const idxScore=compPts+acadPts+consPts+achPts;
  const PL=[["Competitive",compPts,"var(--acc)","swords"],["Academic mastery",acadPts,"#70417B","grad"],["Consistency",consPts,"var(--streak)","flame"],["Achievements",achPts,"var(--ok)","award"]];
  return`<div class="lbo"><div class="lbh"><div><span class="lbt">${ico('sparkles',13)} BMSCE LMS Contribution Index</span><h1>Leaderboard</h1><p>Ranked from verified XP across courses, quizzes, assignments, daily streaks, and proctored coding contests.</p></div><div class="lbs"><span class="lbtr">${ico('trophy',64)}</span><div class="lbsc"><div class="row" style="justify-content:center;gap:8px"><span class="slv">${tier}</span></div><b>${xp.toLocaleString()} XP</b><div class="lbr">Rank <strong>#${board.me.rank}</strong> of ${board.totalUsers}</div></div></div></div>
<div class="card"><h3 style="margin-bottom:12px">Top learners by total XP</h3><table><tr><th>Rank</th><th>Student</th><th>Total XP</th></tr>${board.top.map(r=>`<tr style="${r.you?'background:var(--acc-soft)':''}"><td><b>#${r.rank}</b></td><td><span style="display:inline-flex;align-items:center;gap:10px"><span class="av">${escH(r.init)}</span><span>${escH(r.name)}${r.you?' (you)':''}</span></span></td><td><b>${r.xp.toLocaleString()} XP</b></td></tr>`).join('')}</table></div>
<div class="card"><h3>Activity pillar breakdown (${idxScore} pts)</h3><div class="lbar">${PL.map(x=>`<i style="flex:${Math.max(1,x[1])};background:${x[2]}"></i>`).join('')}</div>${PL.map(x=>`<div class="lpr"><span class="lpi" style="background:var(--card2);color:var(--acc)">${ico(x[3],15)}</span><b>${x[0]}</b><em>${x[1]} pts</em></div>`).join('')}</div></div>`;
}};

const gen=(t,sub,stats,rows)=>`${head(t,sub)}<div class="g4">${stats.map(x=>`<div class="stat" style="min-height:126px"><div class="st">${x[0]}</div><div class="sv" style="font-size:28px;margin-top:10px">${x[1]}</div><div class="sf">${x[2]}</div></div>`).join('')}</div><div class="card">${rows.map(r=>`<div class="act"><div><b>${r[0]}</b><div class="mut" style="margin-top:2px">${r[1]}</div></div><button class="vbtn" onclick="location.hash='${r[3]||'contests'}'">${r[2]}</button></div>`).join('')}</div>`;
const rNav=cur=>`<a class="back" href="#prs" style="margin-bottom:14px">${ico('arrowleft',15)} Back to My PRS</a><div class="rnav">${[['industry','Industry readiness','sparkles'],['verify','Verification lab','shieldcheck'],['arena','Coding arena','cpu'],['app','App arena','boxes'],['spec','Spec studio','filetext'],['design','Design round','network'],['security','Security & AI','shieldalert']].map(x=>`<a href="#${x[0]}" class="${x[0]===cur?'on':''}">${ico(x[2],14)} ${x[1]}</a>`).join('')}</div>`;
const rCards=(cur,t,sub,rows)=>`${rNav(cur)}${head(t,sub)}<div class="card">${rows.map(r=>`<div class="act"><div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b>${r[0]}</b><span class="chip">${r[1]}</span></div><div class="mut" style="margin-top:4px">${r[2]}</div></div><button class="pbtn" style="height:36px;padding:0 14px" onclick="CT.toast('${r[3]} — scheduled for your upcoming cohort window')">${r[3]}</button></div>`).join('')}</div>`;

Object.assign(P,{
skills:()=>{
  ensureOv();
  const ov=OV,solved=ov?ov.codingSummary.problemsSolved:0,qDone=ov?ov.quizzesSummary.completed:0,lvl=ov?ov.level:1;
  return gen('Skill analytics','Strengths derived from your submissions, lessons, and quizzes',[["Problems solved",solved,"Contest AC"],["Quizzes completed",qDone,"Graded & practice"],["Courses enrolled",ov?ov.enrolledCourseCount:0,"Active coursework"],["Current level",lvl,(ov?ov.xp:0).toLocaleString()+" XP"]],topics.slice(0,8).map(t=>[t[0],t[2],'Practice','contests']));
},
coding:()=>{
  ensureOv();
  const cs=OV?OV.codingSummary:{totalSubmissions:0,problemsSolved:0,topLanguage:'—'};
  const wk=OV?OV.streak.weekActions:0;
  return gen('Coding analytics','Submission metrics from the code judge',[["Submissions",cs.totalSubmissions,"Total judged"],["Accepted",cs.problemsSolved,"Distinct problems AC"],["Top language",cs.topLanguage,"Most submitted"],["Weekly actions",wk,"Last 7 days"]],[["My submissions","Inspect full source code and per-test verdicts","View submissions","submissions"],["Contests","Solve CIE problems in the coding arena","Open contests","contests"]]);
},
interviews:()=>`${head('AI interviews','Practice realistic mock interviews with structured feedback')}<div class="card" style="text-align:center;padding:44px 24px"><div class="jc-i">${ico('mic',22)}</div><b>No interviews yet</b><p class="mut" style="margin:6px auto 18px;max-width:420px">Complete your Placement Readiness System course lessons and diagnostic quiz to unlock mock interviews.</p><button class="pbtn" onclick="location.hash='courses'">Go to courses</button></div>`,
prs:()=>{
  ensureOv();
  const ov=OV;
  const crsDone=ov?ov.courses.filter(c=>c.pct>=100).length:0;
  const qDone=ov?ov.quizzesSummary.completed:0;
  const asgDone=ov?ov.assignmentsSummary.submitted:0;
  const prsScore=Math.min(100,crsDone*20+qDone*10+asgDone*15+(ov?ov.codingSummary.problemsSolved*10:0)).toFixed(1);
  return gen('My PRS','Placement Readiness Score across your courses, quizzes, assignments, and coding',[["PRS score",prsScore,"Out of 100"],["XP rank",ov?'#'+ov.xpLeaderboard.me.rank:'—',"Department board"],["Quizzes completed",qDone,"Verified attempts"],["Assignments",asgDone,"Submitted"]],[["Course lessons","Complete lessons to earn mastery XP","Open courses","courses"],["Technical diagnostic","Server-graded 20-question assessment","Open quizzes","quizzes"],["Course assignments","Submit deliverables for faculty review","Open assignments","assignments"]]);
},
competency:()=>gen('Competency graph','Engineering competencies mapped from verified coursework',[["Active courses",OV?OV.enrolledCourseCount:0,"Enrolled"],["Quizzes completed",OV?OV.quizzesSummary.completed:0,"Graded"],["Problems solved",OV?OV.codingSummary.problemsSolved:0,"Judge verified"],["Badges earned",OV?(OV.achievements||[]).filter(a=>a.earned).length:0,"Unlocked"]],[["Data Structures & Algorithms","Tracked via Competitive Coding & CIE contests","Open contests","contests"],["Core CS (DBMS, OS, Networks)","Tracked via Technical Aptitude Quizzes","Open quizzes","quizzes"],["Quantitative & Career Readiness","Tracked via PRS Course & Assignments","Open courses","courses"]]),
studio:()=>`<a class="back" href="#dashboard" style="margin-bottom:12px">${ico('arrowleft',14)} Back to dashboard</a>${head('Career studio','Plan your target engineering roles through your PRS coursework')}<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap"><div><span class="chip">Placement readiness</span><h2 style="margin:10px 0 6px">Submit your career target role plan</h2><p class="mut" style="margin-bottom:16px">Complete the Career Target Role &amp; Skill Gap Plan assignment to record your plan.</p><button class="pbtn" onclick="location.hash='assignments'">Open assignments</button></div></div>`,
psycho:()=>`${head('Psychometric profile','Personality traits and engineering role fit overview')}<div class="card"><p class="mut" style="font-size:14px;line-height:1.55">Complete your Placement Readiness System modules and assignments to keep your career readiness profile updated.</p></div>`,
aptitude:()=>{
  ensureOv();
  const qz=(OV&&OV.quizzes)||[];
  return`${head('Aptitude profile','Scores from your completed technical and aptitude quizzes')}<div class="g3">${qz.map(q=>`<div class="card" style="margin:0"><div class="row"><b style="font-size:15.5px">${escH(q.title)}</b><b style="color:var(--acc)">${q.attemptStatus==='submitted'?q.scorePct+'%':'—'}</b></div><div class="mut" style="margin-top:8px">${q.attemptStatus==='submitted'?`Scored ${q.score}/${q.total} · ${q.subject}`:`Not attempted yet · ${q.questionCount} questions`}</div></div>`).join('')}</div>`;
},
projects:()=>`${head('My projects','Submit project deliverables through your course assignments')}<div class="card" style="text-align:center;padding:44px 24px"><div class="jc-i">${ico('folder',22)}</div><b>Submit project deliverables</b><p class="mut" style="margin:8px auto 18px;max-width:420px">Use the Assignments page to submit project reports and receive faculty grades and feedback.</p><button class="pbtn" onclick="location.hash='assignments'">Go to assignments</button></div>`,
company:()=>`${head('Company prep','Practice problems and quizzes tailored for technical interviews')}<div class="card" style="text-align:center;padding:44px 24px"><div class="jc-i">${ico('building',22)}</div><b>Prepare with contests &amp; quizzes</b><p class="mut" style="margin:8px auto 18px;max-width:440px">Solve proctored coding problems and technical aptitude quizzes to build verified readiness.</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="vbtn" onclick="location.hash='quizzes'">Practice quizzes</button><button class="pbtn" onclick="location.hash='contests'">Coding contests</button></div></div>`,
collab:()=>`${head('Project collaboratory','Multidisciplinary faculty research and internship opportunities')}<div class="card"><h3 style="margin-bottom:6px">Biodegradable Drug-Delivery Microcapsules</h3><p class="mut" style="margin-bottom:12px;font-size:14px">Engineer pH-responsive biodegradable polymeric microcapsules for targeted drug delivery.</p><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><span class="chip">Chemical</span><span class="chip">Biomedical</span><span class="chip">CSE</span></div><div class="mut">Dr. Manjunath D R · BMSCE Research Collaboratory</div></div>`,
industry:()=>`${rNav('industry')}${head('Industry readiness','Verified engineering readiness overview')}<div class="card"><div class="mut" style="font-size:14px">Complete coding contests, quizzes, and assignments to build verified evidence across engineering competencies.</div></div>`,
verify:()=>rCards('verify','Verification lab','Review AI-generated pull requests and flag defects',[['Implement secure student payment processing module','Hard · JavaScript','8 planted defects · atomic transactions','Review'],['Implement JWT-protected paginated user lookup','Hard · Python','6 planted defects · keyset ordering','Review'],['AI-written user balance transfer','Medium · TypeScript','4 planted defects · race condition check','Review']]),
arena:()=>rCards('arena','Coding arena','Direct, review, and verify algorithmic solutions',[['Sliding window maximum','Hard · Python','Monotonic deque for O(N) sliding window','Open'],['Count smaller numbers after self','Hard · Python','O(N log N) merge-sort / Fenwick inversion count','Open']]),
app:()=>`${rNav('app')}<div class="card" style="text-align:center;padding:52px 24px"><div class="jc-i">${ico('lock',22)}</div><b>App arena challenge is restricted</b><p class="mut" style="margin-top:8px">Your account is not on the App Arena authorized list.</p></div>`,
spec:()=>rCards('spec','Spec studio','Turn vague asks into crisp engineering specs',[['Add a notifications feature','Medium · Product','Write a concise spec for real-time notifications','Write spec']]),
design:()=>rCards('design','Design round','Practice adaptive system-design interviews',[['High-performance competitive coding platform','Medium · System design','Design a platform supporting concurrent users with fast judging','Start round']]),
security:()=>rCards('security','Security & AI','Audit code for security vulnerabilities',[['Reviewing AI-written code for safety','Medium · AppSec','Audit suggestions and identify security flaws','Start']]),

profile:()=>{
  ensureOv();
  const achs=(OV&&OV.achievements)||[];
  const earnedCnt=achs.filter(a=>a.earned).length;
  const st=OV?OV.streak:{current:0,longest:0,started:'—',weekDays:[false,false,false,false,false,false,false],weekActions:0};
  const recent=OV?OV.recentActivity:[];
  const isAdmin=ROLE()==='admin';
  if(isAdmin&&PROF_TAB==='admin'&&!ADMIN_USERS)APP.loadAdminUsers();
  if(isAdmin&&PROF_TAB==='seb'&&!ADMIN_SEB)APP.loadAdminSeb();

  let tabBody='';
  if(PROF_TAB==='activity'){
    const ch=(OV&&OV.contestHistory)||[];
    const chHTML=`<div class="card" style="margin-top:16px"><h3>${ico('swords',17)} Contest participation</h3><div style="margin-top:10px">${ch.length?`<table><tr><th>Contest</th><th>Status</th><th>Score</th><th>Date</th></tr>${ch.map(x=>`<tr><td><a href="#contest/${escH(x.contestId)}" style="color:var(--tx);font-weight:600">${escH(x.title)}</a></td><td><span class="chip">${x.status==='done'?'Finished':'In progress'}</span></td><td><b>${x.score}</b></td><td class="mut">${x.finishedAt||x.startedAt?new Date(x.finishedAt||x.startedAt).toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'—'}</td></tr>`).join('')}</table>`:'<div class="mut">No contest participation recorded yet.</div>'}</div></div>`;
    tabBody=`<div class="g2e2"><div>${recentActivityHTML(recent)}${chHTML}</div><div>${streakWidgetHTML(st)}</div></div>`;
  }else if(PROF_TAB==='badges'){
    tabBody=`<div class="card"><h3>Achievements &amp; badges (${earnedCnt} / ${achs.length} earned)</h3><p class="mut" style="margin:4px 0 16px">Badges unlock automatically as you complete courses, quizzes, assignments, and streaks.</p><div class="g3">${achs.map(a=>`<div class="card" style="margin:0;background:var(--card2);opacity:${a.earned?1:.58};border-color:${a.earned?'var(--acc-bd)':'var(--bd)'}"><div class="row"><span style="color:${a.earned?'var(--acc)':'var(--mut)'}">${ico(a.icon||'award',20)}</span><span class="chip">${a.earned?'Earned':'Locked'}</span></div><b style="display:block;margin:10px 0 4px;font-size:15px">${escH(a.title)}</b><div class="mut">${escH(a.description)}</div></div>`).join('')}</div></div>`;
  }else if(PROF_TAB==='security'){
    tabBody=`<div class="card"><h3>Password &amp; security</h3><p class="mut" style="margin:4px 0 16px">Passwords are hashed with Argon2id. Changing your password signs out any other active sessions.</p><div class="g2e"><div><label class="mut" for="cp_cur">Current password</label><input id="cp_cur" type="password" class="li" style="margin-top:6px" placeholder="Current password"></div><div><label class="mut" for="cp_new">New password (6+ characters)</label><input id="cp_new" type="password" class="li" style="margin-top:6px" placeholder="New password"></div></div><div style="margin-top:16px"><button class="pbtn" onclick="APP.changePassword()">Update password</button></div></div>`;
  }else if(isAdmin&&PROF_TAB==='admin'){
    tabBody=`<div class="card"><h3>Public signup control</h3><div class="row" style="margin-top:10px;gap:12px;flex-wrap:wrap"><div><b>Public registration is ${ADMIN_SIGNUP_ENABLED?'enabled':'disabled'}</b><div class="mut" style="margin-top:3px">When disabled, only administrator-created accounts can sign in.</div></div><button class="${ADMIN_SIGNUP_ENABLED?'vbtn':'pbtn'}" onclick="APP.adminToggleSignup(${ADMIN_SIGNUP_ENABLED?'false':'true'})">${ADMIN_SIGNUP_ENABLED?'Disable public signup':'Enable public signup'}</button></div></div><div class="card"><h3>User &amp; role management</h3><p class="mut" style="margin:4px 0 16px">Manage registered user roles across BMSCE LMS.</p>${ADMIN_USERS?`<div style="overflow-x:auto"><table><tr><th>ID</th><th>Name</th><th>Email</th><th>Role</th><th>Change role</th></tr>${ADMIN_USERS.map(u=>`<tr><td>#${u.id}</td><td><b>${escH(u.name)}</b></td><td>${escH(u.email)}</td><td><span class="chip">${escH(u.role)}</span></td><td><select class="sel" style="width:126px;height:34px" onchange="APP.adminSetRole(${u.id},this.value)" ${u.id===USER_OBJ().id?'disabled':''}>${['student','faculty','admin'].map(r=>`<option value="${r}" ${u.role===r?'selected':''}>${r}</option>`).join('')}</select></td></tr>`).join('')}</table></div>`:'<p class="mut">Loading users…</p>'}</div>`;
  }else if(isAdmin&&PROF_TAB==='seb'){
    const sebData=ADMIN_SEB;
    const logs=(ADMIN_AUDIT&&ADMIN_AUDIT.logs)||[];
    const sess=(ADMIN_AUDIT&&ADMIN_AUDIT.sessions)||[];
    tabBody=`<div class="card"><div class="row" style="flex-wrap:wrap;gap:10px;margin-bottom:14px"><div><h3>Safe Exam Browser (SEB) &amp; Exam Security Policy</h3><p class="mut" style="margin-top:4px">Global mandatory SEB protection is active for all SEE, CIE, coding contests, and MCQ examinations. Manage approved exam configurations, Browser Exam Keys, download .seb files, and monitor verification logs.</p></div><button class="vbtn" onclick="APP.loadAdminSeb()">Refresh</button></div>${ADMIN_SEB_ERR?`<p style="color:var(--err)">${escH(ADMIN_SEB_ERR)}</p>`:sebData?`<div class="seb-banner ok" style="margin-bottom:14px"><div><b>${ico('shieldcheck',15)} Global Mandatory SEB Protection Active</b><div class="mut" style="margin-top:3px">Every examination (SEE, CIE, Coding, and MCQs) requires a verified SEB session. Mandatory enforcement cannot be disabled.</div></div><span class="seb-pill ok">Mandatory</span></div><div style="overflow-x:auto"><table><tr><th>Contest</th><th>Schedule (IST)</th><th>Exam Mode</th><th>SEB Policy</th><th>BEK Policy</th><th>Active Sessions</th><th>Denied</th><th>Actions</th></tr>${sebData.contests.map(ct=>{
      const s=ct.seb||{};
      const sch=ct.schedule||{};
      const schLine=sch.starts?`${sch.starts} – ${String(sch.ends||'').replace(/^.*,\s*/,'')}`:(ct.dateLabel||'—');
      const durMin=Math.round((ct.durationMs||0)/60000);
      const durTxt=durMin>=60?Math.floor(durMin/60)+'h'+(durMin%60?' '+durMin%60+'m':''):durMin+'m';
      return`<tr><td><b>${escH(ct.title)}</b><div class="mut" style="font-size:12px">${escH(ct.id)} · CK: <code>${escH((s.computedConfigKey||'').slice(0,14))}…</code></div></td><td style="font-size:12px;white-space:nowrap"><div>${escH(schLine)}</div><div class="mut">${escH(durTxt)}${ct.scheduleStatus?' · '+escH(ct.scheduleStatus):''}</div></td><td><span class="seb-chip">${escH(ct.mode)}</span></td><td><b style="color:var(--grn)">Always Mandatory</b></td><td>${s.requireBek?`Required (${(s.browserExamKeys||[]).length} key${(s.browserExamKeys||[]).length===1?'':'s'})`:'<span class="mut">Config Key only</span>'}</td><td>${s.activeSessions||0}</td><td>${s.deniedCount||0}</td><td style="white-space:nowrap"><button class="vbtn" style="height:32px;padding:0 12px;margin-right:6px" onclick="APP.editSebContestModal('${escH(ct.id)}')">Configure</button><a class="vbtn" style="display:inline-flex;align-items:center;height:32px;padding:0 10px;text-decoration:none" href="/api/seb-config?contest=${encodeURIComponent(ct.id)}" download>.seb</a></td></tr>`;
    }).join('')}</table></div>`:'<p class="mut">Loading SEB contest settings…</p>'}</div>
    <div class="card"><div class="row" style="margin-bottom:12px;flex-wrap:wrap;gap:8px"><div><h3>Active SEB Sessions (${sess.length})</h3><p class="mut" style="margin-top:2px">Live server-verified exam sessions bound to contest and browser keys.</p></div></div>${sess.length?`<div style="overflow-x:auto"><table><tr><th>Student</th><th>Contest</th><th>Method</th><th>SEB Version</th><th>Last Active</th><th>Expires</th></tr>${sess.map(x=>`<tr><td><b>${escH(x.user_name||x.user_email||'')}</b><div class="mut" style="font-size:12px">${escH(x.user_email||'')}</div></td><td>${escH(x.contest_id)}</td><td><span class="chip">${escH(x.method)}</span></td><td>${escH(x.seb_version||'—')}</td><td>${relTime(x.last_seen_at)}</td><td>${new Date(x.expires_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}</td></tr>`).join('')}</table></div>`:'<p class="mut">No active SEB sessions yet.</p>'}</div>
    <div class="card"><h3>SEB Verification &amp; Security Audit Log</h3><p class="mut" style="margin:4px 0 12px">Tracks successful verifications, denied standard-browser attempts, expired sessions, and admin configuration changes.</p>${logs.length?`<div style="overflow-x:auto"><table><tr><th>Time</th><th>User</th><th>Contest</th><th>Action</th><th>Status</th><th>Reason / Method</th></tr>${logs.map(l=>`<tr><td style="white-space:nowrap">${relTime(l.created_at)}</td><td>${escH(l.user_email||'anonymous')}</td><td>${escH(l.contest_id||'—')}</td><td>${escH(l.action)}</td><td><span class="${l.status==='verified'?'ok':l.status==='denied'||l.status==='expired'?'bad':'chip'}">${escH(l.status)}</span></td><td><span class="mut">${escH(l.reason||l.method||'—')}</span></td></tr>`).join('')}</table></div>`:'<p class="mut">No SEB audit events recorded yet.</p>'}</div>`;
  }else{
    tabBody=`<div class="card"><h3>General information</h3><p class="mut" style="margin:4px 0 16px">Update your display name and profile photo URL.</p><div class="g2e"><div><label class="mut" for="pf_nm">Display name</label><input id="pf_nm" class="li" style="margin-top:6px" value="${escH(NAME())}" maxlength="80"></div><div><label class="mut">Email address</label><input class="li" style="margin-top:6px;opacity:.72" value="${escH(EMAIL())}" readonly></div></div><div style="margin-top:12px"><label class="mut" for="pf_pic">Profile picture URL (optional https:// link)</label><input id="pf_pic" class="li" style="margin-top:6px" value="${escH(AVATAR())}" placeholder="https://example.com/avatar.png"></div><div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap"><button class="pbtn" onclick="APP.saveProfile()">Save changes</button></div></div>`;
  }

  return`${head('My profile','Manage your account details, activity, achievements, and security settings')}<div class="card"><div class="row" style="justify-content:flex-start;gap:16px;flex-wrap:wrap"><span class="av" style="width:58px;height:58px;font-size:19px;overflow:hidden;border:1px solid var(--bd)">${AV_HTML()}</span><div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:18px">${escH(NAME())}</b><span class="chip">${escH(ROLE_LABEL())}</span></div><div class="mut" style="margin-top:3px">${escH(EMAIL())} · ${(OV?OV.xp:0).toLocaleString()} XP · Level ${OV?OV.level:1}</div></div></div></div>
<div class="ctabs"><span class="${PROF_TAB==='general'?'on':''}" onclick="APP.profTab('general')">General</span><span class="${PROF_TAB==='activity'?'on':''}" onclick="APP.profTab('activity')">Activity &amp; streak</span><span class="${PROF_TAB==='badges'?'on':''}" onclick="APP.profTab('badges')">Badges (${earnedCnt})</span><span class="${PROF_TAB==='security'?'on':''}" onclick="APP.profTab('security')">Password &amp; security</span>${isAdmin?`<span class="${PROF_TAB==='admin'?'on':''}" onclick="APP.profTab('admin')">Admin users</span><span class="${PROF_TAB==='seb'?'on':''}" onclick="APP.profTab('seb')">SEB &amp; Contests</span>`:''}<span onclick="APP.toggleTheme()">${APP.getTheme()==='light'?'Dark':'Light'} mode</span></div>${tabBody}`;
}
});

function syncHeaderStats(){
  const stEl=document.getElementById('hdrStreak');
  const xpEl=document.getElementById('hdrXp');
  const bellB=document.getElementById('hdrBellCnt');
  const hb=document.getElementById('hav');
  if(hb)hb.innerHTML=AV_HTML();
  if(!OV){
    if(stEl)stEl.innerHTML=`${ico('flame',15)} 0-day streak`;
    if(xpEl)xpEl.innerHTML=`${ico('staro',15)} 0 XP`;
    if(bellB){bellB.textContent='0';bellB.style.display='none'}
    return;
  }
  const sc=OV.streak?OV.streak.current:0;
  if(stEl)stEl.innerHTML=`${ico('flame',15)} ${sc}-day streak`;
  if(xpEl)xpEl.innerHTML=`${ico('staro',15)} ${(OV.xp||0).toLocaleString()} XP`;
  if(bellB){
    const n=OV.unreadCount||0;
    bellB.textContent=n>99?'99+':String(n);
    bellB.style.display=n>0?'grid':'none';
  }
}

function showModal(html,maxW='560px'){
  const old=document.getElementById('lmsMdl');if(old)old.remove();
  const m=document.createElement('div');m.id='lmsMdl';m.className='mdl2';
  m.onclick=e=>{if(e.target===m)m.remove()};
  m.innerHTML=`<div class="mdl2c" style="width:min(${maxW},94vw);max-height:86vh;overflow-y:auto">${html}</div>`;
  document.body.appendChild(m);
  return m;
}

window.APP={
  get overview(){return OV},
  clearOverview(){OV=null;OV_LOADING=false;OV_ERR=null;ADMIN_USERS=null;ADMIN_SIGNUP_ENABLED=false;ADMIN_SEB=null;ADMIN_AUDIT=null;ADMIN_SEB_ERR=null;syncHeaderStats()},
  async refreshOverview(silent=false){
    if(!TOK.get()||!window.api)return;
    OV_LOADING=true;
    OV_ERR=null;
    const r=await window.api('GET','/lms/overview');
    OV_LOADING=false;
    if(r.ok&&r.data){
      OV=r.data;
      OV_ERR=null;
      syncHeaderStats();
      if(!silent&&!document.body.classList.contains('arenaMode')&&!document.body.classList.contains('quizMode'))render();
    }else if(!OV){
      OV_ERR=(r.data&&r.data.error)||'Could not load LMS data';
      if(!silent&&!document.body.classList.contains('arenaMode')&&!document.body.classList.contains('quizMode'))render();
    }
  },
  crsTab(t){CRS_TAB=t;render()},
  crsQ(v){CRS_Q=v;render();const inp=document.querySelector('.sinp');if(inp){inp.focus();inp.setSelectionRange(v.length,v.length)}},
  crsSort(v){CRS_SORT=v;render()},
  asgFilter(k,v){if(k==='tab')ASG_TAB=v;else if(k==='q')ASG_Q=v;else if(k==='sort')ASG_SORT=v;else if(k==='crs')ASG_CRS=v;render();if(k==='q'){const inp=document.getElementById('asgq');if(inp){inp.focus();inp.setSelectionRange(v.length,v.length)}}},
  qzFilter(k,v){if(k==='type')QZ_TYPE=v;else if(k==='prog')QZ_PROG=v;else if(k==='prs')QZ_PRS=v;else if(k==='crs')QZ_CRS=v;else if(k==='sort')QZ_SORT=v;render()},
  profTab(t){PROF_TAB=t;render()},
  toggleDashLsr(){DASH_LSR_OPEN=!DASH_LSR_OPEN;try{localStorage.setItem('lmsDashLsr',DASH_LSR_OPEN?'1':'0')}catch(e){}render()},
  setWeeklyGoal(v){WEEKLY_GOAL=String(v||'0');try{localStorage.setItem('lmsWeeklyGoal',WEEKLY_GOAL)}catch(e){}render()},
  openBadges(){PROF_TAB='badges';if(location.hash==='#profile')render();else location.hash='profile'},

  async enrollCourse(id){
    const r=await api('POST',`/courses/${id}/enroll`,{});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not enroll');
    window.CT&&CT.toast('Enrolled in course (+25 XP)');
    await APP.refreshOverview();
  },

  openCourse(id){
    const c=OV&&OV.courses&&OV.courses.find(x=>x.id===id);
    if(!c)return;
    if(!c.enrolled){APP.enrollCourse(id);return}
    showModal(`<div class="a2mh"><div><b style="font-size:16px">${escH(c.code)} · ${escH(c.title)}</b><div class="mut" style="margin-top:2px">${escH(c.author)} · ${c.doneCount}/${c.lessonCount} completed (${c.pct}%) · ${c.xpReward} XP</div></div><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div>
    <div style="margin-top:10px">${c.lessons.length?c.lessons.map(l=>`<div class="act"><div style="display:flex;align-items:center;gap:11px"><input type="checkbox" ${l.done?'checked':''} onchange="APP.toggleLesson(${c.id},${l.id},this.checked)" style="width:17px;height:17px;accent-color:var(--acc);cursor:pointer"><div><b>Lesson ${l.ord}: ${escH(l.title)}</b><div class="mut" style="font-size:12px">${l.done?'Completed (+30 XP)':'Mark complete when finished (+30 XP)'}</div></div></div><span class="${l.done?'qp':'chip'}">${l.done?'Done':'Pending'}</span></div>`).join(''):'<p class="mut">No lessons published yet.</p>'}</div>`,'620px');
  },

  async toggleLesson(courseId,lessonId,done){
    const r=await api('POST',`/courses/${courseId}/lessons/${lessonId}/complete`,{done});
    if(!r.ok){window.CT&&CT.toast(r.data.error||'Could not update lesson');return}
    window.CT&&CT.toast(done?'Lesson completed! Progress saved.':'Lesson marked incomplete');
    await APP.refreshOverview();
    if(document.getElementById('lmsMdl'))APP.openCourse(courseId);
  },

  async joinCourse(){
    const el=document.getElementById('jcode');
    const v=(el?el.value:'').trim().toUpperCase();
    if(v.length<2)return window.CT&&CT.toast('Enter a valid class code');
    const r=await api('POST','/courses/join',{code:v});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Invalid class code');
    window.CT&&CT.toast(r.data.alreadyEnrolled?`Already enrolled in ${r.data.course.title}`:`Enrolled in ${r.data.course.title} (+25 XP)`);
    await APP.refreshOverview(true);
    location.hash='courses';
    render();
  },

  createCourseModal(){
    showModal(`<div class="a2mh"><b>Create new course</b><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div>
    <label class="mut" style="display:block;margin:10px 0 4px">Course code (e.g. DBMS)</label><input id="nc_code" class="li" maxlength="12" placeholder="DBMS">
    <label class="mut" style="display:block;margin:10px 0 4px">Title</label><input id="nc_title" class="li" maxlength="120" placeholder="Database Management Systems">
    <label class="mut" style="display:block;margin:10px 0 4px">Category / tag</label><input id="nc_tag" class="li" maxlength="80" placeholder="Core Computer Science">
    <label class="mut" style="display:block;margin:10px 0 4px">Join code &amp; XP reward</label><div class="g2e"><input id="nc_join" class="li" maxlength="10" placeholder="BMSDBMS"><input id="nc_xp" type="number" class="li" value="400" min="50" max="5000"></div>
    <label class="mut" style="display:block;margin:10px 0 4px">Description</label><textarea id="nc_desc" class="li" style="height:72px;padding:10px" placeholder="Course summary..."></textarea>
    <label class="mut" style="display:block;margin:10px 0 4px">Lessons (one lesson title per line)</label><textarea id="nc_lessons" class="li" style="height:96px;padding:10px" placeholder="Relational Algebra & SQL\nNormalization & Indexing\nTransactions & Concurrency"></textarea>
    <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px"><button class="vbtn" onclick="this.closest('.mdl2').remove()">Cancel</button><button class="pbtn" onclick="APP.submitNewCourse()">Create course</button></div>`);
  },

  async submitNewCourse(){
    const code=document.getElementById('nc_code').value.trim();
    const title=document.getElementById('nc_title').value.trim();
    const tag=document.getElementById('nc_tag').value.trim();
    const joinCode=document.getElementById('nc_join').value.trim();
    const xpReward=+document.getElementById('nc_xp').value||300;
    const description=document.getElementById('nc_desc').value.trim();
    const lessons=document.getElementById('nc_lessons').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    const r=await api('POST','/courses',{code,title,tag,joinCode,xpReward,description,lessons});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not create course');
    const m=document.getElementById('lmsMdl');if(m)m.remove();
    window.CT&&CT.toast('Course created!');
    await APP.refreshOverview();
  },

  openAssignmentModal(id){
    const a=OV&&OV.assignments&&OV.assignments.find(x=>x.id===id);
    if(!a)return;
    const prev=(a.mySubmission&&a.mySubmission.content)||'';
    showModal(`<div class="a2mh"><div><b style="font-size:16px">${escH(a.title)}</b><div class="mut">${escH(a.courseCode)} · Max ${a.maxPoints} pts</div></div><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div>
    ${a.description?`<p class="mut" style="margin:10px 0;line-height:1.5">${escH(a.description)}</p>`:''}
    <label class="mut" style="display:block;margin:10px 0 6px">Your response / solution</label>
    <textarea id="asg_txt" class="li" style="height:170px;padding:12px;line-height:1.5" placeholder="Write your solution, analysis, or project write-up here…">${escH(prev)}</textarea>
    <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px"><button class="vbtn" onclick="this.closest('.mdl2').remove()">Cancel</button><button class="pbtn" onclick="APP.submitAssignmentWork(${a.id})">Save submission</button></div>`,'620px');
  },

  async submitAssignmentWork(id){
    const el=document.getElementById('asg_txt');
    const content=(el?el.value:'').trim();
    const r=await api('POST',`/assignments/${id}/submit`,{content});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not submit assignment');
    const m=document.getElementById('lmsMdl');if(m)m.remove();
    window.CT&&CT.toast(r.data.xpAwarded?`Assignment submitted (+${r.data.xpAwarded} XP)`:'Submission updated');
    await APP.refreshOverview();
  },

  createAssignmentModal(){
    const crs=(OV&&OV.courses)||[];
    showModal(`<div class="a2mh"><b>Post new assignment</b><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div>
    <label class="mut" style="display:block;margin:10px 0 4px">Course</label><select id="na_crs" class="li">${crs.map(c=>`<option value="${c.id}">${escH(c.code)} — ${escH(c.title)}</option>`).join('')}</select>
    <label class="mut" style="display:block;margin:10px 0 4px">Assignment title</label><input id="na_title" class="li" maxlength="140" placeholder="Dynamic Programming Problem Set">
    <div class="g2e" style="margin-top:10px"><div><label class="mut">Max points</label><input id="na_pts" type="number" class="li" style="margin-top:4px" value="100" min="10" max="1000"></div><div><label class="mut">Due in (days)</label><input id="na_due" type="number" class="li" style="margin-top:4px" value="7" min="1" max="180"></div></div>
    <label class="mut" style="display:block;margin:10px 0 4px">Instructions</label><textarea id="na_desc" class="li" style="height:100px;padding:10px" placeholder="Describe deliverables and grading rubric..."></textarea>
    <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px"><button class="vbtn" onclick="this.closest('.mdl2').remove()">Cancel</button><button class="pbtn" onclick="APP.submitNewAssignment()">Publish assignment</button></div>`);
  },

  async submitNewAssignment(){
    const courseId=+document.getElementById('na_crs').value;
    const title=document.getElementById('na_title').value.trim();
    const maxPoints=+document.getElementById('na_pts').value||100;
    const dueDays=+document.getElementById('na_due').value||7;
    const description=document.getElementById('na_desc').value.trim();
    const r=await api('POST','/assignments',{courseId,title,maxPoints,dueDays,description});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not create assignment');
    const m=document.getElementById('lmsMdl');if(m)m.remove();
    window.CT&&CT.toast('Assignment published');
    await APP.refreshOverview();
  },

  reviewSubmissionsModal(asgId){
    const a=OV&&OV.assignments&&OV.assignments.find(x=>x.id===asgId);
    if(!a)return;
    const subs=a.submissions||[];
    showModal(`<div class="a2mh"><b>Submissions · ${escH(a.title)}</b><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div>
    ${subs.length?subs.map(s=>`<div class="card" style="background:var(--card2);margin:10px 0"><div class="row"><b>${escH(s.studentName)} <small class="mut">(${escH(s.studentEmail)})</small></b><small class="mut">${relTime(s.submittedAt)}</small></div><pre class="pre" style="margin:8px 0;max-height:140px;overflow:auto;background:var(--card)">${escH(s.content)}</pre><div class="row" style="gap:8px;flex-wrap:wrap"><input id="gr_${s.id}" type="number" class="li" style="width:110px;height:38px" min="0" max="${a.maxPoints}" value="${s.grade!=null?s.grade:a.maxPoints}"><input id="fb_${s.id}" class="li" style="flex:1;min-width:180px;height:38px" value="${escH(s.feedback)}" placeholder="Feedback for student..."><button class="pbtn" style="height:38px" onclick="APP.gradeStudentSub(${a.id},${s.id})">Save grade</button></div></div>`).join(''):'<p class="mut" style="margin-top:12px">No student submissions yet.</p>'}`,'680px');
  },

  async gradeStudentSub(asgId,subId){
    const grade=parseInt(document.getElementById('gr_'+subId).value,10);
    const feedback=document.getElementById('fb_'+subId).value.trim();
    const r=await api('POST',`/assignments/${asgId}/submissions/${subId}/grade`,{grade,feedback});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not save grade');
    window.CT&&CT.toast('Grade saved');
    await APP.refreshOverview();
    if(document.getElementById('lmsMdl'))APP.reviewSubmissionsModal(asgId);
  },

  async saveProfile(){
    const name=(document.getElementById('pf_nm').value||'').trim();
    const profilePicture=(document.getElementById('pf_pic').value||'').trim();
    const r=await api('PATCH','/me',{name,profilePicture});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not update profile');
    try{localStorage.setItem('lmsUser',JSON.stringify(r.data.user))}catch(e){}
    syncHeaderStats();
    window.CT&&CT.toast('Profile saved');
    render();
  },

  async changePassword(){
    const currentPassword=document.getElementById('cp_cur').value;
    const newPassword=document.getElementById('cp_new').value;
    const r=await api('POST','/auth/password',{currentPassword,newPassword});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not change password');
    if(r.data&&r.data.user){try{localStorage.setItem('lmsUser',JSON.stringify(r.data.user))}catch(e){}}
    document.getElementById('cp_cur').value='';
    document.getElementById('cp_new').value='';
    window.CT&&CT.toast('Password updated');
  },

  async loadAdminUsers(){
    const r=await api('GET','/admin/users');
    if(r.ok&&r.data){ADMIN_USERS=r.data.users;ADMIN_SIGNUP_ENABLED=Boolean(r.data.publicSignupEnabled);render()}
  },

  async adminToggleSignup(enabled){
    const r=await api('PATCH','/admin/settings',{publicSignupEnabled:Boolean(enabled)});
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not update signup setting');
    ADMIN_SIGNUP_ENABLED=Boolean(r.data.publicSignupEnabled);
    if(window.AUTH)AUTH.publicSignupEnabled=ADMIN_SIGNUP_ENABLED;
    window.CT&&CT.toast(`Public signup ${ADMIN_SIGNUP_ENABLED?'enabled':'disabled'}`);
    render();
  },

  async adminSetRole(uid,role){
    const r=await api('PATCH',`/admin/users/${uid}/role`,{role});
    if(!r.ok){window.CT&&CT.toast(r.data.error||'Could not update role');render();return}
    window.CT&&CT.toast(`Updated user #${uid} role to ${role}`);
    await APP.loadAdminUsers();
  },

  openAdminSeb(){
    PROF_TAB='seb';
    location.hash='profile';
    APP.loadAdminSeb();
    render();
  },

  async loadAdminSeb(){
    ADMIN_SEB_ERR=null;
    const [r1,r2]=await Promise.all([api('GET','/admin/contests'),api('GET','/admin/seb/audit')]);
    if(r1.ok&&r1.data)ADMIN_SEB=r1.data;else ADMIN_SEB_ERR=(r1.data&&r1.data.error)||'Could not load SEB settings';
    if(r2.ok&&r2.data)ADMIN_AUDIT=r2.data;
    render();
  },

  editSebContestModal(cid){
    const ct=ADMIN_SEB&&ADMIN_SEB.contests&&ADMIN_SEB.contests.find(x=>x.id===cid);
    if(!ct)return;
    const s=ct.seb||{},st=s.settings||{},sch=ct.schedule||{};
    const schText=sch.starts?`${sch.starts} – ${String(sch.ends||'').replace(/^.*,\s*/,'')} IST`:(ct.dateLabel||'—');
    showModal(`<div class="a2mh"><div><b>SEB Security · ${escH(ct.title)}</b><div class="mut" style="font-size:12px">Contest ID: ${escH(ct.id)} · Current mode: ${escH(ct.mode)} · Schedule: ${escH(schText)}</div></div><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div>
    <div style="display:flex;flex-direction:column;gap:12px;margin-top:12px">
      <div class="g2e">
        <div><label class="mut" style="display:block;margin-bottom:4px">Additional proctoring overlay</label><select id="sb_proc" class="li"><option value="NONE" ${ct.proctoring==='NONE'?'selected':''}>SEB Required Only</option><option value="BASIC" ${ct.proctoring==='BASIC'?'selected':''}>SEB + Basic Proctoring (Tab / Copy logs)</option><option value="STANDARD" ${ct.proctoring==='STANDARD'?'selected':''}>SEB + Standard Proctoring</option></select></div>
        <div style="display:flex;align-items:flex-end;padding-bottom:8px"><span class="seb-chip">${ico('lock',12)} Safe Exam Browser: Always Mandatory</span></div>
      </div>
      <div class="seb-box"><div><b>Computed Config Key (CK):</b> <code style="word-break:break-all">${escH(s.computedConfigKey||'—')}</code></div><div class="mut" style="font-size:12px;margin-top:4px">Derived canonically from this contest's <code>.seb</code> configuration (never exposed to students).</div></div>
      <div><label class="mut" style="display:block;margin-bottom:4px">Permitted SEB versions (comma-separated prefixes, blank = any)</label><input id="sb_ver" class="li" value="${escH((s.permittedVersions||[]).join(', '))}" placeholder="e.g. 3.7, 3.8, 3.9, 3.10"></div>
      <div class="g2e">
        <div style="display:flex;align-items:center"><label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input id="sb_reqbek" type="checkbox" ${s.requireBek?'checked':''} style="width:17px;height:17px;accent-color:var(--acc)"> <span>Require Browser Exam Key (BEK)</span></label></div>
        <div><label class="mut" style="display:block;margin-bottom:4px">Quit password (optional, blank preserves existing)</label><input id="sb_quitpw" type="password" class="li" placeholder="Set SEB quit/unlock password"></div>
      </div>
      <div><label class="mut" style="display:block;margin-bottom:4px">Allowed Browser Exam Keys (64-char SHA-256 hex, one per line or comma-separated)</label><textarea id="sb_beks" class="li" style="height:68px;padding:8px;font-family:var(--mono);font-size:12px" placeholder="64-hex Browser Exam Key(s) from SEB Config Tool">${escH((s.browserExamKeys||[]).join('\n'))}</textarea></div>
      <div><label class="mut" style="display:block;margin-bottom:4px">Custom Config Key override (optional 64-char SHA-256 hex)</label><input id="sb_ck" class="li" style="font-family:var(--mono);font-size:12px" value="${escH(s.customConfigKey||'')}" placeholder="Optional 64-hex Config Key override"></div>
      <div class="g2e" style="gap:8px">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input id="sb_fs" type="checkbox" ${st.browserViewMode!==0?'checked':''}> Fullscreen Kiosk View</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input id="sb_quit" type="checkbox" ${st.allowQuit!==false?'checked':''}> Allow Quit SEB</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input id="sb_clip" type="checkbox" ${st.enablePrivateClipboard!==false?'checked':''}> Private Clipboard</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input id="sb_dev" type="checkbox" ${st.allowDeveloperConsole?'checked':''}> Allow DevTools</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input id="sb_scr" type="checkbox" ${st.allowScreenCapture?'checked':''}> Allow Screen Capture</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input id="sb_rev" type="checkbox"> Revoke existing active SEB sessions</label>
      </div>
    </div>
    <div style="margin-top:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <a class="vbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="/api/seb-config?contest=${encodeURIComponent(ct.id)}" download>Download .seb Config</a>
      <div style="display:flex;gap:8px"><button class="vbtn" onclick="this.closest('.mdl2').remove()">Cancel</button><button class="pbtn" onclick="APP.saveSebContest('${escH(ct.id)}')">Save SEB Settings</button></div>
    </div>`,'680px');
  },

  async saveSebContest(cid){
    const body={
      proctoring:document.getElementById('sb_proc').value,
      permittedVersions:document.getElementById('sb_ver').value,
      requireBek:document.getElementById('sb_reqbek').checked,
      browserExamKeys:document.getElementById('sb_beks').value,
      customConfigKey:document.getElementById('sb_ck').value,
      revokeExisting:document.getElementById('sb_rev').checked,
      settings:{
        browserViewMode:document.getElementById('sb_fs').checked?1:0,
        allowQuit:document.getElementById('sb_quit').checked,
        enablePrivateClipboard:document.getElementById('sb_clip').checked,
        allowDeveloperConsole:document.getElementById('sb_dev').checked,
        allowScreenCapture:document.getElementById('sb_scr').checked
      }
    };
    const qp=document.getElementById('sb_quitpw').value;
    if(qp&&qp.trim())body.quitPassword=qp.trim();
    const r=await api('PATCH',`/admin/contests/${encodeURIComponent(cid)}/seb`,body);
    if(!r.ok)return window.CT&&CT.toast(r.data.error||'Could not save SEB settings');
    const m=document.getElementById('lmsMdl');if(m)m.remove();
    window.CT&&CT.toast('SEB settings updated');
    await APP.loadAdminSeb();
  },

  joinSession(){
    const el=document.getElementById('rcode');
    const v=(el?el.value:'').trim().toUpperCase();
    if(!v)return window.CT&&CT.toast('Enter a room code first');
    window.CT&&CT.toast('Checking room '+v+' — no live instructor session scheduled right now');
  },

  openSearch(){
    let m=document.getElementById('cmdk');
    if(m){m.remove();return}
    const items=[
      ['Dashboard','dashboard','Home overview'],
      ['My courses','courses','Browse courses and lessons'],
      ['Join course','join','Enroll with a class code'],
      ['Assignments','assignments','Submit coursework and view grades'],
      ['Quizzes','quizzes','Technical assessments'],
      ['Assigned problems','problems','Algorithmic topic catalogue'],
      ['Contests','contests','Coding contests'],
      ['CCO SEE L to V Section January 2027','contest/see3-lv-jan2027','02 Jan 2027, 11:15 am IST · 6 problems'],
      ['CCO CIE 3 L to V Section December 2026','contest/cie3-lv','19 Dec 2026, 09:00 am · 4 problems'],
      ['CCO CIE 2 L to V Section December 2026','contest/cie2','05 Dec 2026, 11:15 am · 4 problems'],
      ['CIE 1 5K 5U 5O 2nd NOV 2026','contest/cie1','02 Nov 2026, 03:10 pm · 6 problems'],
      ['CIE 1 Dummy','contest/dummy','22 Oct 2026, 09:50 am · 5 problems'],
      ['My submissions','submissions','Submission history and code'],
      ['Leaderboard','leaderboard','Department XP rankings'],
      ['My profile','profile','Account details, badges and sign out']
    ];
    m=document.createElement('div');m.id='cmdk';m.className='mdl2';
    m.onclick=e=>{if(e.target===m)m.remove()};
    m.innerHTML=`<div class="mdl2c" style="max-width:540px"><div class="a2mh"><h3>Search courses, problems, pages</h3><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div><input id="cmdq" class="li" placeholder="Type a course, contest, or page name…" style="margin-bottom:10px"><div id="cmdres" style="max-height:50vh;overflow-y:auto"></div></div>`;
    document.body.appendChild(m);
    const draw=(q='')=>{
      const ql=q.toLowerCase();
      document.getElementById('cmdres').innerHTML=items.filter(x=>!ql||x[0].toLowerCase().includes(ql)||x[2].toLowerCase().includes(ql)).map(x=>`<a class="qa" style="justify-content:space-between" href="#${x[1]}" onclick="document.getElementById('cmdk').remove()"><span><b>${x[0]}</b></span><span class="mut">${x[2]}</span></a>`).join('')||'<p class="mut" style="padding:10px 0">No matches found.</p>';
    };
    draw();
    const qEl=document.getElementById('cmdq');qEl.focus();qEl.oninput=()=>draw(qEl.value);
  },

  async notif(){
    if(!OV)await APP.refreshOverview(true);
    const list=(OV&&OV.notifications)||[];
    const unread=(OV&&OV.unreadCount)||0;
    showModal(`<div class="a2mh"><div><b>Notifications</b> <span class="chip" style="margin-left:6px">${unread} unread</span></div><div style="display:flex;gap:8px;align-items:center">${unread?`<button class="vbtn" style="height:30px;padding:0 10px;font-size:12px" onclick="APP.markNotifRead()">Mark all read</button>`:''}<button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div></div>
    <div style="margin-top:8px">${list.length?list.map(n=>`<div class="act" style="padding:12px 10px;border-radius:10px;cursor:pointer;background:${n.read?'transparent':'var(--acc-soft)'}" onclick="APP.openNotif(${n.id},'${escH(n.link||'dashboard')}')"><div><div style="display:flex;align-items:center;gap:8px">${n.read?'':'<span style="width:7px;height:7px;border-radius:50%;background:var(--acc);display:inline-block"></span>'}<b>${escH(n.title)}</b></div>${n.body?`<div class="mut" style="margin-top:3px">${escH(n.body)}</div>`:''}</div><small class="mut" style="white-space:nowrap">${relTime(n.createdAt)}</small></div>`).join(''):'<p class="mut">No notifications yet.</p>'}</div>`,'520px');
  },

  async markNotifRead(id){
    const r=await api('POST','/notifications/read',id!==undefined?{id}:{});
    if(r.ok&&OV){OV.notifications=r.data.notifications;OV.unreadCount=r.data.unreadCount;syncHeaderStats()}
    if(id===undefined&&document.getElementById('lmsMdl'))APP.notif();
  },

  async openNotif(id,link){
    await APP.markNotifRead(id);
    const m=document.getElementById('lmsMdl');if(m)m.remove();
    if(link)location.hash=link;
  },

  reviewQuiz(title,sc,pass,st,qid='',kind=''){
    const canRetake=st==='done'&&kind==='Practice'&&qid;
    showModal(`<div class="a2mh"><b>${escH(title)}</b><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div>
    ${st==='await'
      ?`<div class="qs" style="margin:8px 0 14px"><div class="row"><span>Status</span><b style="color:var(--warn)">Awaiting results</b></div><small>Scores pending instructor release</small></div><p class="mut">Your submitted responses are recorded and will be released once graded by your instructor.</p>`
      :`<div class="qs" style="margin:8px 0 14px"><div class="row"><span>Your score</span><b>${sc}%</b></div>${pass?`<small>Passing threshold: ${pass}% · Status: ${sc>=pass?'Passed':'Completed'}</small>`:'<small>Status: Passed</small>'}</div><p class="mut">Your attempt and XP reward are recorded on your profile.</p>${canRetake?`<div style="margin-top:16px;display:flex;justify-content:flex-end"><button class="pbtn" onclick="this.closest('.mdl2').remove();Quiz.startStandalone('${escH(qid)}')">Retake practice quiz</button></div>`:''}`}`,'480px');
  }
};

const COLL=new Set();
const RAIL_PRIMARY=new Set(['dashboard','courses','join','assignments','quizzes','session','problems','contests','submissions']);
function sideHTML(act,r){
  const L=(n,isFoot=false)=>{
    const cls=[n[0]==act?'on':'',(!isFoot&&!RAIL_PRIMARY.has(n[0]))?'rail-sec':''].filter(Boolean).join(' ');
    const lbl=escH(n[1]);
    return`<a href="#${n[0]}" class="${cls}" title="${lbl}" aria-label="${lbl}">${ico(n[2],19)}<span>${lbl}</span></a>`;
  };
  const moreIco=`<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>`;
  return`<div class="logo" onclick="location.hash='dashboard'" style="cursor:pointer" title="BMSCE LMS"><i>${ico('codexml',19)}</i><span>BMSCE LMS</span></div><nav class="snav">`+
    TOP.map(n=>L(n,false)).join('')+
    NAV.map(g=>{
      const open=!COLL.has(g[0]);
      return`<div class="grp" onclick="toggleGrp('${g[0]}')"><span>${g[0].replace('&','&amp;')}</span><span class="chv ${open?'':'cl'}">${ico('up',13)}</span></div>`+(open?g[1].map(n=>L(n,false)).join(''):'');
    }).join('')+
    `<div class="rail-div" aria-hidden="true"></div><button type="button" class="rail-more" onclick="APP.toggleSidebar(false)" title="Show all navigation" aria-label="Show all navigation">${moreIco}</button>`+
    `</nav><div class="sfoot">${L(['profile','My profile','user'],true).replace(`class="${'profile'==act?'on':''}"`,`class="${r=='profile'?'on':''}"`)}</div>`;
}
window.toggleGrp=g=>{COLL.has(g)?COLL.delete(g):COLL.add(g);const r=(window.ROUTE||'dashboard').split('/')[0];side.innerHTML=sideHTML(r=='contest'?'contests':r,r)};
APP.toggleSidebar=force=>{
  const next=typeof force==='boolean'?force:!document.body.classList.contains('col');
  document.body.classList.toggle('col',next);
  const btn=document.getElementById('tg');
  if(btn){
    btn.setAttribute('aria-expanded',next?'false':'true');
    const lbl=next?'Expand sidebar':'Collapse sidebar';
    btn.title=lbl;
    btn.setAttribute('aria-label',lbl);
  }
};

APP.getTheme=()=>{try{return localStorage.getItem('lmsTheme')==='dark'?'dark':'light'}catch(e){return'light'}};
APP.applyTheme=t=>{
  const light=t==='light';
  if(light)document.documentElement.setAttribute('data-theme','light');
  else document.documentElement.removeAttribute('data-theme');
  const b=document.getElementById('themeBtn');
  if(b){b.innerHTML=ico(light?'sun':'moon',18);b.title=light?'Switch to dark mode':'Switch to light mode'}
  if(window.Arena&&Arena.syncTheme)Arena.syncTheme(light?'light':'dark');
};
APP.toggleTheme=()=>{
  const next=APP.getTheme()==='light'?'dark':'light';
  try{localStorage.setItem('lmsTheme',next)}catch(e){}
  APP.applyTheme(next);
  if(window.ROUTE==='profile')render();
  window.CT&&CT.toast(next==='light'?'Light mode enabled':'Dark mode enabled');
};

document.querySelector('header').innerHTML=`<button class="hamb" onclick="document.body.classList.toggle('nav-open')" aria-label="Menu">${ico('menu',20)}</button><div class="search" onclick="APP.openSearch()" style="cursor:pointer"><span class="sl">${ico('search',16)} <span class="sl-tx">Search courses, problems, pages</span></span><kbd>${KBD_KEY}</kbd></div><div class="sp"></div><span class="pill o" id="hdrStreak" title="Current streak" style="cursor:pointer" onclick="location.hash='problems'">${ico('flame',15)} 0-day streak</span><span class="pill y" id="hdrXp" title="Total XP" style="cursor:pointer" onclick="location.hash='leaderboard'">${ico('staro',15)} 0 XP</span><span class="hi" id="themeBtn" style="cursor:pointer" onclick="APP.toggleTheme()" title="Toggle theme">${ico(APP.getTheme()==='light'?'sun':'moon',18)}</span><span class="bell" style="cursor:pointer" onclick="APP.notif()" title="Notifications">${ico('bell',18)}<b id="hdrBellCnt" style="display:none">0</b></span><div class="hav-w" id="havw"><button type="button" class="hav" id="hav" onclick="APP.toggleUserMenu(event)">${AV_HTML()}</button></div>`;
APP.applyTheme(APP.getTheme());

APP.openShortcuts=()=>{
  const rows=[
    [KBD_KEY,'Search courses, problems, pages'],
    ['Ctrl Enter','Run sample tests (Contest Arena)'],
    ['Ctrl Shift Enter','Submit solution (Contest Arena)'],
    ['Ctrl [ / ]','Previous / Next problem (Contest Arena)'],
    ['Esc','Close dialogs and menus']
  ];
  showModal(`<div class="a2mh"><b>Keyboard shortcuts</b><button class="a2ib" onclick="this.closest('.mdl2').remove()">✕</button></div><div style="margin-top:8px">${rows.map(r=>`<div class="act" style="padding:10px 4px"><span>${escH(r[1])}</span><kbd>${escH(r[0])}</kbd></div>`).join('')}</div>`,'440px');
};
APP.toggleUserMenu=e=>{
  e&&e.stopPropagation();
  const ex=document.getElementById('umenu');if(ex){ex.remove();return}
  const w=document.getElementById('havw');if(!w)return;
  const kbdIco=`<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M8 15h8"/></svg>`;
  const userIco=`<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>`;
  const outIco=`<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`;
  const m=document.createElement('div');m.id='umenu';m.className='umenu';
  m.innerHTML=`<div class="um-h"><b title="${escH(NAME())}">${escH(NAME())}</b><small title="${escH(EMAIL())}">${escH(EMAIL())}</small><span class="um-role">${escH(ROLE_LABEL())}</span></div><div class="um-sec"><a class="um-r" href="#profile" onclick="document.getElementById('umenu').remove()">${userIco}<span>Profile &amp; settings</span></a><button type="button" class="um-r" onclick="document.getElementById('umenu').remove();APP.openShortcuts()">${kbdIco}<span>Keyboard shortcuts</span></button></div><div class="um-sec um-sec-end"><button type="button" class="um-r um-out" onclick="document.getElementById('umenu').remove();AUTH.out()">${outIco}<span>Log out</span></button></div>`;
  w.appendChild(m);
};
document.addEventListener('click',e=>{const m=document.getElementById('umenu');if(m&&!e.target.closest('#havw'))m.remove()});

function render(){
  const au=TOK.get();
  let full=location.hash.slice(1)||(au?'dashboard':'landing');
  if(!location.hash)history.replaceState(null,'','#'+full);
  let pathPart=full.split('?')[0];
  if(!au&&!/^(landing|login|signup|forgot|reset)$/.test(pathPart)){
    if(full&&full!=='dashboard'&&full!=='change-password'){try{sessionStorage.setItem('lmsNext',full)}catch(e){}full='login';pathPart='login';history.replaceState(null,'','#login')}
    else if(full==='change-password'){full='login';pathPart='login';history.replaceState(null,'','#login')}
    else{full='landing';pathPart='landing';history.replaceState(null,'','#landing')}
  }
  if(au&&/^(login|signup|forgot|change-password)$/.test(pathPart)){full='dashboard';pathPart='dashboard';history.replaceState(null,'','#dashboard')}
  const r=pathPart.split('/')[0],act=r=='contest'?'contests':r=='quiz'?'quizzes':r;window.ROUTE=pathPart;
  const isArena=/\/arena$/.test(pathPart);
  const isSq=/^quiz\//.test(pathPart);
  const st=window.CTX&&CTX.ST;
  const isQuiz=isSq||!!(isArena&&window.Quiz&&st&&st.attempt&&st.attempt.status==='live'&&!Quiz.isDone(pathPart.split('/')[1]||st.contest.id,st.attempt.startedAt));
  if(!isArena&&window.Arena&&Arena.forget)Arena.forget();
  document.body.classList.toggle('arenaMode',isArena&&!isQuiz);
  document.body.classList.toggle('quizMode',isQuiz);
  document.body.classList.toggle('pub',/^(landing|login|signup|forgot|reset)$/.test(r));
  syncHeaderStats();
  side.innerHTML=sideHTML(act,r);
  view.innerHTML=(P[r]||P.dashboard)();
  scrollTo(0,0);
  if(window.afterRender)afterRender(pathPart);
}
const tgBtn=document.getElementById('tg');
if(tgBtn){tgBtn.setAttribute('aria-expanded','true');tgBtn.title='Collapse sidebar';tgBtn.setAttribute('aria-label','Collapse sidebar');tgBtn.onclick=()=>APP.toggleSidebar()}
addEventListener('hashchange',render);
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&TOK.get()&&!document.body.classList.contains('arenaMode')&&!document.body.classList.contains('quizMode')){e.preventDefault();APP.openSearch()}});
document.addEventListener('click',e=>{
  if(document.body.classList.contains('quizMode')&&e.target.closest&&(e.target.closest('aside a')||e.target.closest('aside .logo')||e.target.closest('header .search'))){
    e.preventDefault();e.stopPropagation();window.CT&&CT.toast('Quiz lockdown active — submit the quiz before leaving.');return;
  }
  if(e.target.closest&&(e.target.closest('aside a')||e.target.closest('.scrim')))document.body.classList.remove('nav-open');
},true);
addEventListener('hashchange',()=>document.body.classList.remove('nav-open'));
