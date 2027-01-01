'use strict';
const { db, tx, dayStr, nowMs, getContestWindowState } = require('./db');

function parseDayMs(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

function getStreak(userId) {
  const rows = db.prepare('SELECT day,actions FROM activity_days WHERE user_id=? ORDER BY day ASC').all(userId);
  const daySet = new Set(rows.map(r => r.day));
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  // Current streak (consecutive days up to today, or yesterday if not yet active today)
  let current = 0;
  let cursor = daySet.has(dayStr(todayMid)) ? todayMid : todayMid - 86400000;
  while (daySet.has(dayStr(cursor))) {
    current++;
    cursor -= 86400000;
  }

  // Longest streak
  let longest = 0, run = 0, prevMs = null;
  for (const r of rows) {
    const ms = parseDayMs(r.day);
    if (prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1) run++;
    else run = 1;
    if (run > longest) longest = run;
    prevMs = ms;
  }

  // Current Sun..Sat week flags
  const dow = now.getDay();
  const sunMs = todayMid - dow * 86400000;
  const weekDays = [];
  for (let i = 0; i < 7; i++) weekDays.push(daySet.has(dayStr(sunMs + i * 86400000)));

  const weekStartStr = dayStr(todayMid - 6 * 86400000);
  const weekActions = db.prepare('SELECT COALESCE(SUM(actions),0) n FROM activity_days WHERE user_id=? AND day>=?').get(userId, weekStartStr).n;
  const started = rows.length
    ? new Date(parseDayMs(rows[0].day)).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })
    : 'Today';

  return { current, longest, started, weekDays, weekActions };
}

function notify(userId, type, title, body = '', link = 'dashboard') {
  db.prepare('INSERT INTO notifications(user_id,type,title,body,link,created_at) VALUES(?,?,?,?,?,?)')
    .run(userId, type, title, body, link, Date.now());
}

function awardXp(userId, amount, reason, ref) {
  if (!amount || amount <= 0) return false;
  const r = db.prepare('INSERT OR IGNORE INTO xp_events(user_id,amount,reason,ref,created_at) VALUES(?,?,?,?,?)')
    .run(userId, amount, reason, ref, Date.now());
  return r.changes > 0;
}

function unlockAchievement(userId, code) {
  const r = db.prepare('INSERT OR IGNORE INTO user_achievements(user_id,code,earned_at) VALUES(?,?,?)')
    .run(userId, code, Date.now());
  if (r.changes > 0) {
    const ach = db.prepare('SELECT title,description FROM achievements WHERE code=?').get(code);
    if (ach) notify(userId, 'achievement', `Badge Earned: ${ach.title}`, ach.description, 'profile');
    return true;
  }
  return false;
}

function touchActivity(userId) {
  const d = dayStr();
  db.prepare('INSERT INTO activity_days(user_id,day,actions) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET actions=actions+1')
    .run(userId, d);
  const st = getStreak(userId);
  if (st.current >= 3) {
    if (unlockAchievement(userId, 'streak_3')) awardXp(userId, 75, '3-day learning streak bonus', 'ach:streak_3');
  }
  return st;
}

function getUserXp(userId) {
  const xp = db.prepare('SELECT COALESCE(SUM(amount),0) xp FROM xp_events WHERE user_id=?').get(userId).xp;
  const level = Math.max(1, Math.floor(xp / 1000) + 1);
  return { xp, level, nextLevelXp: level * 1000 };
}

function listAchievements(userId) {
  return db.prepare(`
    SELECT a.code,a.title,a.description,a.icon,ua.earned_at
    FROM achievements a
    LEFT JOIN user_achievements ua ON ua.code=a.code AND ua.user_id=?
    ORDER BY a.sort_order ASC
  `).all(userId).map(r => ({
    code: r.code,
    title: r.title,
    description: r.description,
    icon: r.icon,
    earned: Boolean(r.earned_at),
    earnedAt: r.earned_at || null
  }));
}

function listCoursesForUser(userId) {
  const courses = db.prepare('SELECT * FROM courses ORDER BY id ASC').all();
  return courses.map(c => {
    const enr = db.prepare('SELECT enrolled_at,completed_at,progress_pct,status_note FROM enrollments WHERE user_id=? AND course_id=?').get(userId, c.id);
    const lessons = db.prepare(`
      SELECT l.id,l.ord,l.title,lp.completed_at
      FROM lessons l
      LEFT JOIN lesson_progress lp ON lp.lesson_id=l.id AND lp.user_id=?
      WHERE l.course_id=?
      ORDER BY l.ord ASC
    `).all(userId, c.id).map(l => ({
      id: l.id,
      ord: l.ord,
      title: l.title,
      done: Boolean(l.completed_at),
      completedAt: l.completed_at || null
    }));
    const totalLessons = lessons.length;
    const doneLessons = lessons.filter(l => l.done).length;
    const students = db.prepare('SELECT COUNT(*) n FROM enrollments WHERE course_id=?').get(c.id).n;
    const enrolled = Boolean(enr);
    const pct = !enrolled
      ? 0
      : totalLessons > 0
        ? Math.round((doneLessons / totalLessons) * 100)
        : (enr.progress_pct != null ? enr.progress_pct : (enr.completed_at ? 100 : 0));
    const status = !enrolled ? 'Available' : (pct >= 100 ? 'Completed' : 'In Progress');
    const nextLesson = lessons.find(l => !l.done);
    const note = !enrolled
      ? `Class code: ${c.join_code} · Click to enroll`
      : (totalLessons === 0 && enr.status_note)
        ? enr.status_note
        : pct >= 100
          ? 'All lessons done so far. New work will appear here.'
          : nextLesson
            ? `Next: ${nextLesson.title}`
            : 'Next: Waiting for first lesson';
    return {
      id: c.id,
      code: c.code,
      title: c.title,
      description: c.description,
      tag: c.tag,
      author: c.instructor_name || 'Faculty',
      init: (c.instructor_name || c.code || 'F').trim()[0].toUpperCase(),
      xpReward: c.xp_reward,
      xpLabel: `${c.xp_reward} XP`,
      joinCode: c.join_code,
      enrolled,
      enrolledAt: enr ? enr.enrolled_at : null,
      completedAt: enr ? enr.completed_at : null,
      lessonCount: totalLessons,
      doneCount: doneLessons,
      lessonsLabel: totalLessons ? `${doneLessons}/${totalLessons} lessons` : 'No lessons yet',
      note,
      students,
      status,
      pct,
      lessons
    };
  });
}

function enrollInCourse(userId, course) {
  return tx(() => {
    const t = Date.now();
    const r = db.prepare('INSERT OR IGNORE INTO enrollments(user_id,course_id,enrolled_at) VALUES(?,?,?)').run(userId, course.id, t);
    touchActivity(userId);
    if (r.changes > 0) {
      awardXp(userId, 25, `Enrolled in ${course.title}`, `enroll:${course.id}`);
      notify(userId, 'course', `Enrolled in ${course.code}`, `You are now enrolled in ${course.title}.`, 'courses');
      const cnt = db.prepare('SELECT COUNT(*) n FROM enrollments WHERE user_id=?').get(userId).n;
      if (cnt >= 2) unlockAchievement(userId, 'course_explorer');
    }
    return { alreadyEnrolled: r.changes === 0 };
  });
}

function setLessonCompletion(userId, courseId, lessonId, done = true) {
  return tx(() => {
    const course = db.prepare('SELECT * FROM courses WHERE id=?').get(courseId);
    if (!course) return { error: 'Course not found', code: 404 };
    const enr = db.prepare('SELECT * FROM enrollments WHERE user_id=? AND course_id=?').get(userId, courseId);
    if (!enr) return { error: 'Enroll in this course first', code: 403 };
    const lesson = db.prepare('SELECT * FROM lessons WHERE id=? AND course_id=?').get(lessonId, courseId);
    if (!lesson) return { error: 'Lesson not found', code: 404 };

    const t = Date.now();
    if (done) {
      const r = db.prepare('INSERT OR IGNORE INTO lesson_progress(user_id,lesson_id,completed_at) VALUES(?,?,?)').run(userId, lessonId, t);
      touchActivity(userId);
      if (r.changes > 0) {
        awardXp(userId, 30, `Completed lesson: ${lesson.title}`, `lesson:${lessonId}`);
        unlockAchievement(userId, 'lesson_finisher');
      }
    } else {
      db.prepare('DELETE FROM lesson_progress WHERE user_id=? AND lesson_id=?').run(userId, lessonId);
    }

    const total = db.prepare('SELECT COUNT(*) n FROM lessons WHERE course_id=?').get(courseId).n;
    const completed = db.prepare('SELECT COUNT(*) n FROM lesson_progress lp JOIN lessons l ON l.id=lp.lesson_id WHERE lp.user_id=? AND l.course_id=?').get(userId, courseId).n;
    if (total > 0 && completed >= total) {
      db.prepare('UPDATE enrollments SET completed_at=COALESCE(completed_at,?) WHERE user_id=? AND course_id=?').run(t, userId, courseId);
      if (awardXp(userId, course.xp_reward, `Completed course: ${course.title}`, `course:${courseId}`)) {
        notify(userId, 'course', `Course Completed: ${course.title}`, `You earned +${course.xp_reward} XP for completing all lessons!`, 'courses');
      }
      unlockAchievement(userId, 'course_master');
    } else if (completed < total) {
      db.prepare('UPDATE enrollments SET completed_at=NULL WHERE user_id=? AND course_id=?').run(userId, courseId);
    }

    return { ok: true, courses: listCoursesForUser(userId), xp: getUserXp(userId) };
  });
}

function listAssignmentsForUser(user) {
  const rows = db.prepare(`
    SELECT a.*,c.code course_code,c.title course_title,
           EXISTS(SELECT 1 FROM enrollments e WHERE e.user_id=? AND e.course_id=a.course_id) enrolled
    FROM assignments a
    JOIN courses c ON c.id=a.course_id
    ORDER BY COALESCE(a.due_at, 9999999999999) ASC, a.id DESC
  `).all(user.id);

  const isStaff = user.role === 'faculty' || user.role === 'admin';
  return rows.map(a => {
    const sub = db.prepare('SELECT id,content,submitted_at,updated_at,grade,feedback,graded_at FROM assignment_submissions WHERE assignment_id=? AND user_id=?').get(a.id, user.id);
    const out = {
      id: a.id,
      courseId: a.course_id,
      courseCode: a.course_code,
      courseTitle: a.course_title,
      enrolled: Boolean(a.enrolled),
      title: a.title,
      description: a.description,
      dueAt: a.due_at || null,
      maxPoints: a.max_points,
      mySubmission: sub ? {
        id: sub.id,
        content: sub.content,
        submittedAt: sub.submitted_at,
        updatedAt: sub.updated_at,
        grade: sub.grade,
        feedback: sub.feedback || '',
        gradedAt: sub.graded_at || null
      } : null
    };
    if (isStaff) {
      out.submissions = db.prepare(`
        SELECT s.id,s.user_id,u.name student_name,u.email student_email,s.content,s.submitted_at,s.updated_at,s.grade,s.feedback,s.graded_at
        FROM assignment_submissions s
        JOIN users u ON u.id=s.user_id
        WHERE s.assignment_id=?
        ORDER BY s.updated_at DESC
      `).all(a.id).map(s => ({
        id: s.id,
        userId: s.user_id,
        studentName: s.student_name,
        studentEmail: s.student_email,
        content: s.content,
        submittedAt: s.submitted_at,
        grade: s.grade,
        feedback: s.feedback || ''
      }));
    }
    return out;
  });
}

function submitAssignment(userId, assignmentId, content) {
  return tx(() => {
    const asg = db.prepare('SELECT * FROM assignments WHERE id=?').get(assignmentId);
    if (!asg) return { error: 'Assignment not found', code: 404 };
    const t = Date.now();
    // Auto-enroll in open course if submitting assignment
    db.prepare('INSERT OR IGNORE INTO enrollments(user_id,course_id,enrolled_at) VALUES(?,?,?)').run(userId, asg.course_id, t);
    db.prepare(`
      INSERT INTO assignment_submissions(assignment_id,user_id,content,submitted_at,updated_at)
      VALUES(?,?,?,?,?)
      ON CONFLICT(assignment_id,user_id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at
    `).run(assignmentId, userId, content, t, t);

    touchActivity(userId);
    const firstSubmit = awardXp(userId, 75, `Submitted assignment: ${asg.title}`, `assignment:${assignmentId}`);
    unlockAchievement(userId, 'assignment_pro');
    if (firstSubmit) notify(userId, 'assignment', `Assignment Submitted`, `Your submission for "${asg.title}" was saved (+75 XP).`, 'assignments');
    return { ok: true, xpAwarded: firstSubmit ? 75 : 0 };
  });
}

function gradeSubmission(graderId, assignmentId, subId, grade, feedback) {
  return tx(() => {
    const asg = db.prepare('SELECT * FROM assignments WHERE id=?').get(assignmentId);
    if (!asg) return { error: 'Assignment not found', code: 404 };
    const sub = db.prepare('SELECT * FROM assignment_submissions WHERE id=? AND assignment_id=?').get(subId, assignmentId);
    if (!sub) return { error: 'Submission not found', code: 404 };
    if (!Number.isInteger(grade) || grade < 0 || grade > asg.max_points) {
      return { error: `Grade must be an integer between 0 and ${asg.max_points}`, code: 400 };
    }
    const t = Date.now();
    db.prepare('UPDATE assignment_submissions SET grade=?,feedback=?,graded_by=?,graded_at=? WHERE id=?')
      .run(grade, feedback, graderId, t, subId);
    awardXp(sub.user_id, 50, `Graded assignment: ${asg.title}`, `assignment_graded:${assignmentId}`);
    notify(sub.user_id, 'grade', `Assignment Graded: ${asg.title}`, `Score: ${grade}/${asg.max_points}${feedback ? ' — ' + feedback : ''}`, 'assignments');
    return { ok: true };
  });
}

function listQuizzesForUser(userId) {
  const quizzes = db.prepare('SELECT * FROM quizzes ORDER BY sort_order ASC, created_at DESC').all();
  return quizzes.map(q => {
    const att = db.prepare(`
      SELECT attempt_key,status,score,total,started_at,submitted_at
      FROM quiz_attempts
      WHERE quiz_id=? AND user_id=?
      ORDER BY COALESCE(submitted_at, started_at) DESC, id DESC
      LIMIT 1
    `).get(q.id, userId);
    const done = Boolean(att && att.status === 'submitted');
    const pendingRev = Boolean(att && att.status === 'pending_review');
    const inProg = Boolean(att && att.status === 'in_progress');
    const total = (att && att.total) || q.display_questions || q.question_count || 10;
    const scorePct = done ? Math.round(((att.score || 0) / Math.max(1, total)) * 100) : null;
    let scheduleState = null;
    if (q.contest_id) {
      const cRow = db.prepare('SELECT id,status,info_json FROM contests WHERE id=?').get(q.contest_id);
      if (cRow) {
        const win = getContestWindowState(cRow, nowMs());
        scheduleState = {
          phase: win.phase,
          enforced: win.enforced,
          startsAtMs: win.startsAtMs,
          endsAtMs: win.endsAtMs,
          startsLabel: win.startsLabel,
          endsLabel: win.endsLabel
        };
      }
    }
    return {
      id: q.id,
      title: q.title,
      subject: q.subject,
      kind: q.kind,
      description: q.description,
      courseId: q.course_id,
      contestId: q.contest_id,
      questionCount: q.display_questions != null ? q.display_questions : q.question_count,
      timeLimitMin: q.time_limit_min,
      closedLabel: q.closed_label || '',
      scheduleState,
      xpReward: q.xp_reward,
      passPct: q.pass_pct,
      attemptStatus: done ? 'submitted' : pendingRev ? 'pending_review' : inProg ? 'in_progress' : 'not_started',
      score: done ? att.score : null,
      total,
      scorePct,
      passed: done ? scorePct >= (q.pass_pct || 0) : false,
      submittedAt: att ? att.submitted_at : null
    };
  });
}

function isContestQuizDone(userId, contestId, attemptStartedAt) {
  if (!contestId || !attemptStartedAt) return false;
  const q = db.prepare('SELECT 1 FROM quizzes WHERE id=?').get(contestId);
  if (!q) return true; // Contests without a paired quiz go straight to coding arena
  const row = db.prepare("SELECT status FROM quiz_attempts WHERE quiz_id=? AND user_id=? AND attempt_key=?").get(contestId, userId, String(attemptStartedAt));
  return Boolean(row && row.status === 'submitted');
}

function checkQuizWindow(quiz, action = 'enter') {
  if (!quiz || !quiz.contest_id) return { win: null, blocked: null };
  const cRow = db.prepare('SELECT id,status,info_json FROM contests WHERE id=?').get(quiz.contest_id);
  if (!cRow) return { win: null, blocked: null };
  const win = getContestWindowState(cRow, nowMs());
  if (!win.enforced) return { win, blocked: null };
  if (win.beforeStart) {
    return { win, blocked: { error: `This examination has not started yet. Scheduled start: ${win.startsLabel}.`, code: 403 } };
  }
  if (win.afterEnd) {
    const msg = (action === 'submit' || action === 'save')
      ? `This examination ended at ${win.endsLabel}. New submissions are closed.`
      : `This examination ended at ${win.endsLabel}. Entry is closed.`;
    return { win, blocked: { error: msg, code: 403 } };
  }
  return { win, blocked: null };
}

function startOrResumeQuiz(userId, quizId, attemptKey = 'standalone') {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?').get(quizId);
  if (!quiz) return { error: 'Quiz not found', code: 404 };
  const { win, blocked } = checkQuizWindow(quiz, 'enter');
  if (blocked) return blocked;
  const qs = db.prepare('SELECT ord,question,code,prompt,options_json,points FROM quiz_questions WHERE quiz_id=? ORDER BY ord ASC').all(quizId)
    .map(r => ({
      ord: r.ord,
      q: r.question,
      code: r.code || null,
      prompt: r.prompt || null,
      opts: JSON.parse(r.options_json || '[]'),
      points: r.points
    }));
  if (!qs.length) return { error: 'Quiz has no questions configured', code: 400 };

  const key = String(attemptKey || 'standalone').slice(0, 64);
  const t = nowMs();
  const durMs = (quiz.time_limit_min || 20) * 60 * 1000;
  const maxExp = (win && win.enforced && Number.isFinite(win.endsAtMs)) ? Math.min(t + durMs, win.endsAtMs) : (t + durMs);

  let att = db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id=? AND user_id=? AND attempt_key=?').get(quizId, userId, key);
  // Allow retaking Practice standalone quizzes if previous attempt was already submitted and key === 'standalone'
  if (att && att.status === 'submitted' && quiz.kind === 'Practice' && key === 'standalone') {
    const newKey = 'practice-' + t;
    db.prepare('INSERT INTO quiz_attempts(quiz_id,user_id,attempt_key,started_at,expires_at,answers_json,current_idx,total,status) VALUES(?,?,?,?,?,?,0,?,?)')
      .run(quizId, userId, newKey, t, maxExp, JSON.stringify(new Array(qs.length).fill(null)), qs.length, 'in_progress');
    att = db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id=? AND user_id=? AND attempt_key=?').get(quizId, userId, newKey);
  } else if (!att) {
    db.prepare('INSERT INTO quiz_attempts(quiz_id,user_id,attempt_key,started_at,expires_at,answers_json,current_idx,total,status) VALUES(?,?,?,?,?,?,0,?,?)')
      .run(quizId, userId, key, t, maxExp, JSON.stringify(new Array(qs.length).fill(null)), qs.length, 'in_progress');
    att = db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id=? AND user_id=? AND attempt_key=?').get(quizId, userId, key);
  }

  let answers = [];
  try { answers = JSON.parse(att.answers_json || '[]'); } catch (e) {}
  if (!Array.isArray(answers) || answers.length !== qs.length) {
    answers = new Array(qs.length).fill(null);
  }
  const effectiveExp = (win && win.enforced && Number.isFinite(win.endsAtMs))
    ? Math.min(att.expires_at || (att.started_at + durMs), win.endsAtMs)
    : (att.expires_at || (att.started_at + durMs));

  return {
    quiz: {
      id: quiz.id,
      title: quiz.title,
      subject: quiz.subject,
      kind: quiz.kind,
      contestId: quiz.contest_id,
      timeLimitMin: quiz.time_limit_min || 20,
      xpReward: quiz.xp_reward,
      passPct: quiz.pass_pct
    },
    questions: qs,
    attempt: {
      attemptKey: att.attempt_key,
      status: att.status,
      startedAt: att.started_at,
      expiresAt: effectiveExp,
      currentIdx: att.current_idx || 0,
      answers,
      score: att.score,
      total: att.total || qs.length
    }
  };
}

function saveQuizProgress(userId, quizId, attemptKey, answers, currentIdx) {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?').get(quizId);
  if (!quiz) return { error: 'Quiz not found', code: 404 };
  const { blocked } = checkQuizWindow(quiz, 'save');
  if (blocked) return blocked;
  const key = String(attemptKey || 'standalone').slice(0, 64);
  const att = db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id=? AND user_id=? AND attempt_key=?').get(quizId, userId, key);
  if (!att) return { error: 'Quiz attempt not found', code: 404 };
  if (att.status !== 'in_progress') return { error: 'Quiz already submitted', code: 409 };
  const qCount = db.prepare('SELECT COUNT(*) n FROM quiz_questions WHERE quiz_id=?').get(quizId).n;
  const cleanAns = Array.from({ length: qCount }, (_, i) => {
    const v = Array.isArray(answers) ? answers[i] : null;
    return Number.isInteger(v) && v >= 0 && v < 10 ? v : null;
  });
  const idx = Number.isInteger(currentIdx) ? Math.max(0, Math.min(qCount - 1, currentIdx)) : att.current_idx;
  db.prepare('UPDATE quiz_attempts SET answers_json=?,current_idx=? WHERE id=?')
    .run(JSON.stringify(cleanAns), idx, att.id);
  return { ok: true, savedAt: nowMs() };
}

function submitQuizAttempt(userId, quizId, attemptKey, answers) {
  return tx(() => {
    const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?').get(quizId);
    if (!quiz) return { error: 'Quiz not found', code: 404 };
    const { blocked } = checkQuizWindow(quiz, 'submit');
    if (blocked) return blocked;
    const key = String(attemptKey || 'standalone').slice(0, 64);
    let att = db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id=? AND user_id=? AND attempt_key=?').get(quizId, userId, key);
    if (!att) {
      const started = startOrResumeQuiz(userId, quizId, key);
      if (started.error) return started;
      att = db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id=? AND user_id=? AND attempt_key=?').get(quizId, userId, key);
    }
    if (att.status === 'submitted') {
      const pct = Math.round(((att.score || 0) / Math.max(1, att.total || 1)) * 100);
      return { ok: true, alreadySubmitted: true, score: att.score, total: att.total, scorePct: pct, passed: pct >= (quiz.pass_pct || 0), xpAwarded: 0 };
    }

    const qRows = db.prepare('SELECT ord,answer_index,points FROM quiz_questions WHERE quiz_id=? ORDER BY ord ASC').all(quizId);
    let storedAns = [];
    try { storedAns = JSON.parse(att.answers_json || '[]'); } catch (e) {}
    const srcAns = Array.isArray(answers) ? answers : storedAns;
    const cleanAns = qRows.map((_, i) => {
      const v = srcAns[i];
      return Number.isInteger(v) && v >= 0 && v < 10 ? v : null;
    });

    let score = 0, total = 0;
    qRows.forEach((q, i) => {
      total += q.points || 1;
      if (cleanAns[i] === q.answer_index) score += q.points || 1;
    });

    const t = Date.now();
    db.prepare("UPDATE quiz_attempts SET answers_json=?,score=?,total=?,submitted_at=?,status='submitted' WHERE id=?")
      .run(JSON.stringify(cleanAns), score, total, t, att.id);

    touchActivity(userId);
    const scorePct = Math.round((score / Math.max(1, total)) * 100);
    const passed = scorePct >= (quiz.pass_pct || 0);
    const xpRef = quiz.contest_id ? `quiz:${quiz.id}:${key}` : `quiz:${quiz.id}`;
    const awarded = awardXp(userId, quiz.xp_reward, `Completed quiz: ${quiz.title} (${scorePct}%)`, xpRef) ? quiz.xp_reward : 0;
    if (scorePct >= 70) unlockAchievement(userId, 'quiz_ace');
    notify(userId, 'quiz', `Quiz Completed: ${quiz.title}`, `You scored ${score}/${total} (${scorePct}%)${awarded ? ` and earned +${awarded} XP` : ''}.`, quiz.contest_id ? `contest/${quiz.contest_id}` : 'quizzes');

    return { ok: true, score, total, scorePct, passed, xpAwarded: awarded };
  });
}

function recordAcceptedProblem(userId, contestId, problemId, problemTitle) {
  tx(() => {
    touchActivity(userId);
    const gotXp = awardXp(userId, 100, `Solved "${problemTitle}" (${contestId.toUpperCase()})`, `solve:${contestId}:${problemId}`);
    unlockAchievement(userId, 'code_solver');
    if (gotXp) notify(userId, 'contest', `Accepted: ${problemTitle}`, `You earned +100 XP for solving ${problemId} in ${contestId.toUpperCase()}.`, 'submissions');
  });
}

function listNotifications(userId) {
  const rows = db.prepare('SELECT id,type,title,body,link,read_at,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC, id DESC LIMIT 40').all(userId);
  const unreadCount = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL').get(userId).n;
  return {
    unreadCount,
    notifications: rows.map(n => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link || 'dashboard',
      read: Boolean(n.read_at),
      createdAt: n.created_at
    }))
  };
}

function markNotificationsRead(userId, id = null) {
  const t = Date.now();
  if (id != null) {
    db.prepare('UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?').run(t, +id || 0, userId);
  } else {
    db.prepare('UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE user_id=? AND read_at IS NULL').run(t, userId);
  }
  return listNotifications(userId);
}

function getXpLeaderboard(userId) {
  const rows = db.prepare(`
    SELECT u.id,u.name,COALESCE(SUM(x.amount),0) xp
    FROM users u
    LEFT JOIN xp_events x ON x.user_id=u.id
    WHERE u.role='student' OR u.id=?
    GROUP BY u.id
    ORDER BY xp DESC, u.id ASC
  `).all(userId);

  let rank = 0, prev = null;
  const ranked = rows.map((r, i) => {
    if (r.xp !== prev) { rank = i + 1; prev = r.xp; }
    const init = r.name.split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase() || 'U';
    return { rank, userId: r.id, name: r.name, init, xp: r.xp, you: r.id === userId };
  });
  const top = ranked.slice(0, 10);
  const me = ranked.find(r => r.you) || { rank: ranked.length + 1, userId, name: 'You', init: 'U', xp: 0, you: true };
  if (!top.some(r => r.you)) top.push(me);
  return { top, me, totalUsers: ranked.length };
}

function getRecentActivity(userId) {
  const items = [];
  for (const s of db.prepare(`
    SELECT s.verdict,s.passed,s.total,s.created_at,COALESCE(s.source,'contest') source,
           COALESCE(s.problem_title,p.title,s.problem_id) title,
           COALESCE(p.level,CASE WHEN COALESCE(s.source,'contest')='practice' THEN 'Advanced' ELSE 'Contest' END) level
    FROM submissions s
    LEFT JOIN problems p ON p.contest_id=s.contest_id AND p.id=s.problem_id
    WHERE s.user_id=?
    ORDER BY s.created_at DESC LIMIT 5
  `).all(userId)) {
    const isAc = s.verdict === 'Accepted';
    items.push({
      kind: 'code',
      title: `${isAc ? 'Solved' : 'Attempted'} ${s.title}`,
      subtitle: isAc
        ? `${s.level || 'Advanced'} coding problem`
        : `${s.level || 'Practice'} coding problem · ${s.verdict} (${s.passed}/${s.total})`,
      scoreLabel: isAc ? 'Accepted' : '',
      at: s.created_at
    });
  }
  for (const q of db.prepare(`
    SELECT qa.status,qa.score,qa.total,COALESCE(qa.submitted_at,qa.started_at) ts,qz.title,qz.subject
    FROM quiz_attempts qa
    JOIN quizzes qz ON qz.id=qa.quiz_id
    WHERE qa.user_id=? AND qa.status IN ('submitted','pending_review') AND COALESCE(qa.submitted_at,qa.started_at) IS NOT NULL
    ORDER BY COALESCE(qa.submitted_at,qa.started_at) DESC LIMIT 5
  `).all(userId)) {
    const pending = q.status === 'pending_review';
    const pct = pending ? null : Math.round(((q.score || 0) / Math.max(1, q.total || 1)) * 100);
    items.push({
      kind: 'score',
      title: `Completed ${q.title}`,
      subtitle: pending ? 'Awaiting results' : `Scored ${pct}%`,
      scoreLabel: pending ? 'Awaiting results' : `Scored ${pct}%`,
      at: q.ts
    });
  }
  for (const a of db.prepare(`
    SELECT s.updated_at,s.grade,a.title,a.max_points,c.code
    FROM assignment_submissions s
    JOIN assignments a ON a.id=s.assignment_id
    JOIN courses c ON c.id=a.course_id
    WHERE s.user_id=?
    ORDER BY s.updated_at DESC LIMIT 5
  `).all(userId)) {
    items.push({
      kind: 'score',
      title: `${a.grade != null ? 'Graded' : 'Submitted'} "${a.title}"`,
      subtitle: `${a.code} Assignment`,
      scoreLabel: a.grade != null ? `Grade: ${a.grade}/${a.max_points}` : 'Submitted',
      at: a.updated_at
    });
  }
  for (const l of db.prepare(`
    SELECT lp.completed_at,l.title,c.title course_title
    FROM lesson_progress lp
    JOIN lessons l ON l.id=lp.lesson_id
    JOIN courses c ON c.id=l.course_id
    WHERE lp.user_id=?
    ORDER BY lp.completed_at DESC LIMIT 5
  `).all(userId)) {
    items.push({
      kind: 'code',
      title: `Completed lesson "${l.title}"`,
      subtitle: l.course_title,
      scoreLabel: '',
      at: l.completed_at
    });
  }
  for (const a of db.prepare(`
    SELECT a.contest_id,a.status,a.started_at,a.finished_at,a.score_override,c.title
    FROM attempts a
    JOIN contests c ON c.id=a.contest_id
    WHERE a.user_id=?
    ORDER BY COALESCE(a.finished_at,a.started_at) DESC LIMIT 5
  `).all(userId)) {
    const sc = a.score_override != null
      ? a.score_override
      : 100 * db.prepare("SELECT COUNT(DISTINCT problem_id) n FROM submissions WHERE user_id=? AND contest_id=? AND verdict='Accepted'").get(userId, a.contest_id).n;
    items.push({
      kind: a.status === 'done' ? 'score' : 'code',
      title: `${a.status === 'done' ? 'Completed' : 'Participated in'} "${a.title}"`,
      subtitle: `Coding contest · ${a.status === 'done' ? 'Finished' : 'Live attempt'}`,
      scoreLabel: a.status === 'done' ? `Score: ${sc}` : 'In progress',
      at: a.finished_at || a.started_at || Date.now()
    });
  }
  items.sort((a, b) => b.at - a.at);
  return items.slice(0, 8);
}

function getOverview(user) {
  const xpInfo = getUserXp(user.id);
  const streak = getStreak(user.id);
  const courses = listCoursesForUser(user.id);
  const assignments = listAssignmentsForUser(user);
  const quizzes = listQuizzesForUser(user.id);
  const achievements = listAchievements(user.id);
  const notifs = listNotifications(user.id);
  const xpBoard = getXpLeaderboard(user.id);
  const recentActivity = getRecentActivity(user.id);
  const contestHistory = db.prepare(`
    SELECT a.contest_id,a.status,a.started_at,a.finished_at,a.score_override,c.title
    FROM attempts a
    JOIN contests c ON c.id=a.contest_id
    WHERE a.user_id=?
    ORDER BY COALESCE(a.finished_at,a.started_at) DESC
  `).all(user.id).map(a => ({
    contestId: a.contest_id,
    title: a.title,
    status: a.status,
    startedAt: a.started_at || null,
    finishedAt: a.finished_at || null,
    score: a.score_override != null
      ? a.score_override
      : 100 * db.prepare("SELECT COUNT(DISTINCT problem_id) n FROM submissions WHERE user_id=? AND contest_id=? AND verdict='Accepted'").get(user.id, a.contest_id).n
  }));
  const subStats = db.prepare(`
    SELECT COUNT(*) total,
           COUNT(DISTINCT CASE WHEN verdict='Accepted' THEN
             CASE WHEN COALESCE(source,'contest')='practice' THEN 'practice:'||COALESCE(problem_title,problem_id)
                  ELSE contest_id||':'||problem_id END
           END) solved
    FROM submissions WHERE user_id=?
  `).get(user.id);
  const topLangRow = db.prepare('SELECT language,COUNT(*) n FROM submissions WHERE user_id=? GROUP BY language ORDER BY n DESC LIMIT 1').get(user.id);

  const enrolledCourses = courses.filter(c => c.enrolled);
  const submittedAsg = assignments.filter(a => a.mySubmission).length;
  const pendingAsg = assignments.filter(a => a.enrolled && !a.mySubmission).length;
  const completedQuizzes = quizzes.filter(q => q.attemptStatus === 'submitted').length;

  return {
    xp: xpInfo.xp,
    level: xpInfo.level,
    nextLevelXp: xpInfo.nextLevelXp,
    streak,
    courses,
    enrolledCourseCount: enrolledCourses.length,
    assignments,
    assignmentsSummary: {
      total: assignments.length,
      submitted: submittedAsg,
      pending: pendingAsg
    },
    quizzes,
    quizzesSummary: {
      total: quizzes.length,
      completed: completedQuizzes
    },
    codingSummary: {
      totalSubmissions: subStats.total || 0,
      problemsSolved: subStats.solved || 0,
      contestsParticipated: contestHistory.length,
      topLanguage: topLangRow ? topLangRow.language : '—'
    },
    contestHistory,
    achievements,
    unreadCount: notifs.unreadCount,
    notifications: notifs.notifications,
    recentActivity,
    xpLeaderboard: xpBoard
  };
}

module.exports = {
  getStreak,
  touchActivity,
  notify,
  awardXp,
  unlockAchievement,
  getUserXp,
  listAchievements,
  listCoursesForUser,
  enrollInCourse,
  setLessonCompletion,
  listAssignmentsForUser,
  submitAssignment,
  gradeSubmission,
  listQuizzesForUser,
  isContestQuizDone,
  startOrResumeQuiz,
  saveQuizProgress,
  submitQuizAttempt,
  recordAcceptedProblem,
  listNotifications,
  markNotificationsRead,
  getXpLeaderboard,
  getOverview
};
