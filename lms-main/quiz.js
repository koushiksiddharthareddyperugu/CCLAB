/* Database-backed Technical Aptitude lockdown quiz (server-loaded questions, server-saved answers, server-graded). */
(()=>{
const S=window.CTX,esc=S.esc,$=id=>document.getElementById(id);

let curCid='',curAttempt='',curMode='contest',quizMeta=null,activeQs=[],idx=0,ans=[],endAt=0,mounted=null,qTimer=null,saving=false,submitting=false;
const doneKeys=new Set();

const fmtMin=ms=>{
  const s=Math.floor(Math.max(0,ms)/1000);
  const m=Math.floor(s/60),r=s%60;
  return String(m).padStart(2,'0')+':'+String(r).padStart(2,'0');
};

async function syncToServer(){
  if(!curCid||submitting)return;
  saving=true;
  const sv=$('qzsv');if(sv)sv.innerHTML=`${ico('clock',13)} Saving to database…`;
  const r=await window.api('POST',`/quizzes/${encodeURIComponent(curCid)}/save`,{attemptKey:curAttempt,answers:ans,currentIdx:idx});
  saving=false;
  const sv2=$('qzsv');
  if(sv2)sv2.innerHTML=r.ok?`${ico('checkcircle',13)} All answers saved to server`:`${ico('warn',13)} Offline — keep page open`;
}

function draw(){
  const host=$('qzHost');
  if(!host)return;
  if(!activeQs.length){
    host.innerHTML='<div class="qz-wrap"><div class="qz-card" style="text-align:center;padding:48px 24px"><b>Loading quiz questions from database…</b></div></div>';
    return;
  }
  const total=activeQs.length,q=activeQs[idx]||activeQs[0],sel=ans[idx],pct=((idx+1)/total)*100;
  const qHtml=esc(q.q).replace(/\n/g,'<br>');
  const subj=esc((quizMeta&&quizMeta.subject)||'Technical Aptitude');
  host.innerHTML=`
    <div class="qz-wrap">
      <div class="qz-lock">
        ${ico('warn',14)} ${ico('lock',13)}
        <span>Quiz lockdown active. Browser back, sidebar links, and the logo are disabled until you submit. Every attempt to leave is recorded.</span>
      </div>

      <div class="qz-hdr">
        <div class="qz-hdr-top">
          <b>Question ${idx+1} of ${total}</b>
          <div class="qz-hdr-rt">
            <span class="qz-mon">${ico('shieldcheck',14)} ${window.CT&&CT.isSeb()?'SEB Verified':'Monitored'}</span>
            <span class="qz-tm">${ico('clock',14)} <span id="qztm">${fmtMin(endAt-Date.now())}</span></span>
          </div>
        </div>
        <div class="qz-prog"><i style="width:${pct}%"></i></div>
        <div class="qz-saved" id="qzsv">${ico('checkcircle',13)} ${saving?'Saving to database…':'All answers saved to server'}</div>
      </div>

      <div class="qz-sec">
        <div class="qz-sec-l">
          <span class="qz-badge">${subj}</span>
          <span class="qz-subt">${esc((quizMeta&&quizMeta.title)||'Programming concepts, DBMS, OS, networking fundamentals.')}</span>
        </div>
        <span class="qz-sec-r">Question ${idx+1} of ${total} in this section</span>
      </div>

      <div class="qz-card">
        <div class="qz-meta">
          <span>${q.points||1} point${(q.points||1)===1?'':'s'}</span>
          <span class="qz-badge">${subj}</span>
        </div>
        <div class="qz-q">${qHtml}</div>
        ${q.code?`<pre class="qz-code">${esc(q.code)}</pre>`:''}
        ${q.prompt?`<div class="qz-prompt">${esc(q.prompt)}</div>`:''}
        <div class="qz-opts">
          ${q.opts.map((o,i)=>`
            <button type="button" class="qz-opt ${sel===i?'on':''}" onclick="Quiz.pick(${i})">
              <span class="qz-rad">${sel===i?ico('checkcircle',16):'<i class="qz-dot"></i>'}</span>
              <span>${esc(o)}</span>
            </button>
          `).join('')}
        </div>
        <div class="qz-foot">
          <button type="button" class="qz-prev" ${idx===0?'disabled':''} onclick="Quiz.prev()">${ico('chevleft',14)} Previous</button>
          ${idx<total-1
            ?`<button type="button" class="qz-next" onclick="Quiz.next()">Next ${ico('chevright',14)}</button>`
            :`<button type="button" class="qz-submit" ${submitting?'disabled':''} onclick="Quiz.submit(false)">${ico('checkcircle',15)} ${submitting?'Submitting…':'Submit Quiz'}</button>`
          }
        </div>
      </div>

      <div class="qz-nav">
        ${activeQs.map((_,i)=>{
          const cls=i===idx?'on':(ans[i]!==null?'ans':'');
          return`<button type="button" class="qz-nb ${cls}" onclick="Quiz.go(${i})">${i+1}</button>`;
        }).join('')}
      </div>
    </div>`;
}

function tickQuiz(){
  const el=$('qztm');
  const left=endAt-Date.now();
  if(el)el.textContent=fmtMin(left);
  if(left<=0&&activeQs.length&&!submitting){clearInterval(qTimer);qTimer=null;Quiz.submit(true)}
}

const Quiz=window.Quiz={
  isDone(cid,attemptId){
    if(!cid||!attemptId)return false;
    if(doneKeys.has(cid+':'+String(attemptId)))return true;
    const st=S.ST;
    if(st&&st.contest&&st.contest.id===cid&&st.attempt&&String(st.attempt.startedAt)===String(attemptId)&&st.attempt.quizDone)return true;
    return false;
  },
  clearContest(cid){
    for(const k of [...doneKeys]){if(k.startsWith(cid+':'))doneKeys.delete(k)}
    if(S.ST&&S.ST.contest&&S.ST.contest.id===cid&&S.ST.attempt)S.ST.attempt.quizDone=false;
    S.setD('codingEnd_'+cid,null);
  },
  async mount(cid,attemptId,_qCount=10,mode='contest'){
    const root=$('arena');
    if(!root||root===mounted)return;
    mounted=root;
    curCid=cid;
    curAttempt=String(attemptId||'standalone');
    curMode=mode;
    activeQs=[];
    quizMeta=null;
    submitting=false;
    root.classList.add('qz-arena');
    root.innerHTML=`<div id="qzHost" class="qz-page"></div><div id="fso" class="fso" style="display:none"><div class="card" style="max-width:420px;text-align:center"><h2>Fullscreen required</h2><p class="mut" style="margin:12px 0 18px">This quiz is proctored. Return to fullscreen to continue — exits are recorded.</p><button class="btn" onclick="CT.fsBack()">Return to fullscreen</button></div></div>`;
    draw();

    const r=await window.api('POST',`/quizzes/${encodeURIComponent(cid)}/start`,{attemptKey:curAttempt});
    if(mounted!==root)return;
    if(!r.ok){
      S.toast((r.data&&r.data.error)||'Could not load quiz');
      Quiz.forget();
      location.hash=mode==='standalone'?'quizzes':'contest/'+cid;
      render();
      return;
    }
    const d=r.data;
    if(d.attempt&&d.attempt.status==='submitted'&&mode==='contest'){
      doneKeys.add(cid+':'+curAttempt);
      if(S.ST&&S.ST.attempt)S.ST.attempt.quizDone=true;
      Quiz.forget();
      render();
      return;
    }
    quizMeta=d.quiz;
    activeQs=d.questions||[];
    curAttempt=d.attempt.attemptKey;
    ans=Array.isArray(d.attempt.answers)&&d.attempt.answers.length===activeQs.length?d.attempt.answers:new Array(activeQs.length).fill(null);
    idx=Math.max(0,Math.min(activeQs.length-1,d.attempt.currentIdx||0));
    endAt=d.attempt.expiresAt||(Date.now()+20*60*1000);
    draw();
    clearInterval(qTimer);
    qTimer=setInterval(tickQuiz,1000);
  },
  startStandalone(qid){
    if(window.SEB_REQ&&window.CT&&!CT.isSeb()){CT.sebModal('');return}
    if(!(window.CT&&CT.isSeb())){const d=document.documentElement,req=d.requestFullscreen||d.webkitRequestFullscreen;try{req&&Promise.resolve(req.call(d)).catch(()=>{})}catch(e){}}
    Quiz.forget();
    location.hash='quiz/'+qid;
  },
  forget(){
    if(mounted)mounted.classList.remove('qz-arena');
    mounted=null;
    clearInterval(qTimer);
    qTimer=null;
  },
  pick(i){ans[idx]=i;draw();syncToServer()},
  prev(){if(idx>0){idx--;draw();syncToServer()}},
  next(){if(idx<activeQs.length-1){idx++;draw();syncToServer()}},
  go(i){if(i>=0&&i<activeQs.length){idx=i;draw();syncToServer()}},
  async submit(auto){
    if(submitting||!activeQs.length)return;
    const unanswered=ans.filter(x=>x===null).length;
    if(!auto&&unanswered>0&&!confirm(`Submit quiz? You have ${unanswered} unanswered question${unanswered===1?'':'s'}.`))return;
    submitting=true;
    draw();
    const r=await window.api('POST',`/quizzes/${encodeURIComponent(curCid)}/submit`,{attemptKey:curAttempt,answers:ans});
    submitting=false;
    if(!r.ok){
      draw();
      S.toast((r.data&&r.data.error)||'Could not submit quiz. Please try again.');
      return;
    }
    const res=r.data;
    doneKeys.add(curCid+':'+curAttempt);
    if(curMode==='contest'){
      if(S.ST&&S.ST.attempt)S.ST.attempt.quizDone=true;
      S.setD('codingEnd_'+curCid,0);
    }
    clearInterval(qTimer);
    qTimer=null;
    mounted=null;
    const nextHash=curMode==='standalone'?'quizzes':'contest/'+curCid;
    const xpNote=res.xpAwarded?` · +${res.xpAwarded} XP`:'';
    const msg=curMode==='standalone'
      ?`Quiz submitted! Score: ${res.score}/${res.total} (${res.scorePct}%)${xpNote}`
      :`Quiz submitted (${res.score}/${res.total}${xpNote})! Click "Enter Coding Arena" to begin coding.`;
    if(window.APP&&APP.refreshOverview)APP.refreshOverview();
    location.hash=nextHash;
    try{document.fullscreenElement&&document.exitFullscreen()}catch(e){}
    S.toast(msg);
    render();
  }
};
})();
