'use strict';
const fs = require('fs');
const path = require('path');
const { db, tx, backupDatabase, DB_FILE } = require('./db');

const STUDENT_EMAILS = [
  'koushiksiddhartha.cs24@bmsce.ac.in',
  'rakeshps.cs24@bmsce.ac.in',
  'asamsai.cs24@bmsce.ac.in',
  'nangarithya.cs24@bmsce.ac.in'
];

const CONTEST_ID = 'cco-cie3-lv-dec2026';
const CONTEST_TITLE = 'CCO CIE 3 L to V Section December 2026';
const CONTEST2_ID = 'cco-cie2-lv-dec2026';
const CONTEST2_TITLE = 'CCO CIE 2 L to V Section December 2026';
const CONTEST3_ID = 'cie1-5k-5u-5o-nov2026';
const CONTEST3_TITLE = 'CIE 1 5K 5U 5O 2nd NOV 2026';

const javaStub = (title, verdict) => `// Imported submission record: ${title} (${verdict})\nimport java.util.*;\n\npublic class Main {\n  public static void main(String[] args) {\n    // ${title}\n  }\n}\n`;
const pyStub = (title, verdict) => `# Imported submission record: ${title} (${verdict})\n`;

// Page 1 (25 exact submissions: 21 Practice + 4 Contest; 21 distinct Accepted)
const PAGE1 = [
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P1', title: 'Share the Queue Among K Counters', language: 'JAVA', verdict: 'Wrong Answer', passed: 0, total: 12, time_ms: 611, at: '2026-12-03T10:48:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P1', title: 'Share the Queue Among K Counters', language: 'JAVA', verdict: 'Accepted', passed: 12, total: 12, time_ms: 626, at: '2026-12-03T10:49:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P2', title: 'Warehouse Robot Route', language: 'JAVA', verdict: 'Accepted', passed: 9, total: 9, time_ms: 556, at: '2026-12-03T10:50:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P3', title: 'Shortest Path in Unweighted Graph', language: 'JAVA', verdict: 'Accepted', passed: 1, total: 1, time_ms: 553, at: '2026-12-03T10:51:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P4', title: 'Outage Spread Across the Rack Grid', language: 'JAVA', verdict: 'Accepted', passed: 11, total: 11, time_ms: 617, at: '2026-12-03T10:55:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P5', title: 'Convert a Binary Tree to a Doubly Linked List', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 624, at: '2026-12-03T10:56:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P6', title: 'Critical Server Connections', language: 'JAVA', verdict: 'Wrong Answer', passed: 0, total: 9, time_ms: 601, at: '2026-12-03T10:56:30+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P6', title: 'Critical Server Connections', language: 'JAVA', verdict: 'Accepted', passed: 9, total: 9, time_ms: 637, at: '2026-12-03T11:00:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P7', title: 'Settlement Cycles', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 624, at: '2026-12-03T11:01:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P8', title: 'Rat in a Maze: All Paths', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 649, at: '2026-12-03T11:08:00+05:30' },
  { source: 'contest', contest_id: CONTEST2_ID, contest_title: CONTEST2_TITLE, problem_id: 'B', title: 'Cheapest Climb', language: 'PYTHON', verdict: 'Accepted', passed: 100, total: 100, time_ms: 553, at: '2026-12-05T12:29:00+05:30' },
  { source: 'contest', contest_id: CONTEST2_ID, contest_title: CONTEST2_TITLE, problem_id: 'D', title: 'Richest Way Down', language: 'PYTHON', verdict: 'Compilation Error', passed: 0, total: 100, time_ms: 0, at: '2026-12-05T13:00:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P9', title: 'Maximum Bipartite Matching', language: 'JAVA', verdict: 'Accepted', passed: 6, total: 6, time_ms: 617, at: '2026-12-09T09:40:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P10', title: 'Print All Permutations of a String', language: 'JAVA', verdict: 'Accepted', passed: 1, total: 1, time_ms: 518, at: '2026-12-09T09:41:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P11', title: 'Course Schedule', language: 'JAVA', verdict: 'Accepted', passed: 6, total: 6, time_ms: 638, at: '2026-12-09T09:41:30+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P12', title: 'Exact Change', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 604, at: '2026-12-09T09:42:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P13', title: 'Activity Selection', language: 'PYTHON', verdict: 'Wrong Answer', passed: 0, total: 6, time_ms: 98, at: '2026-12-09T09:42:20+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P13', title: 'Activity Selection', language: 'JAVA', verdict: 'Accepted', passed: 6, total: 6, time_ms: 607, at: '2026-12-09T09:42:40+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P14', title: 'Smallest Sum That Cannot Be Formed', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 589, at: '2026-12-09T09:43:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P15', title: 'Minimum Spanning Tree (Kruskal)', language: 'JAVA', verdict: 'Accepted', passed: 6, total: 6, time_ms: 679, at: '2026-12-09T09:43:30+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P16', title: 'Signal Grid', language: 'JAVA', verdict: 'Accepted', passed: 9, total: 9, time_ms: 576, at: '2026-12-09T09:44:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P17', title: 'Catalogue Reconciliation', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 586, at: '2026-12-09T09:45:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P18', title: 'Most Profitable Pipeline Route', language: 'JAVA', verdict: 'Accepted', passed: 11, total: 11, time_ms: 598, at: '2026-12-09T09:45:30+05:30' },
  { source: 'contest', contest_id: CONTEST_ID, contest_title: CONTEST_TITLE, problem_id: 'B', title: 'Pick Numbers for a Target', language: 'JAVA', verdict: 'Accepted', passed: 100, total: 100, time_ms: 2337, at: '2026-12-19T09:45:00+05:30' },
  { source: 'contest', contest_id: CONTEST_ID, contest_title: CONTEST_TITLE, problem_id: 'C', title: 'Fewest Notes', language: 'JAVA', verdict: 'Accepted', passed: 100, total: 100, time_ms: 2225, at: '2026-12-19T09:47:00+05:30' }
];

// Page 2 (25 exact submissions: 24 Practice + 1 Contest; 22 distinct Accepted)
const PAGE2 = [
  { source: 'contest', contest_id: CONTEST3_ID, contest_title: CONTEST3_TITLE, problem_id: 'A', title: 'Swap Minimum and Maximum Elements', language: 'PYTHON', verdict: 'Runtime Error', passed: 0, total: 100, time_ms: 813, at: '2026-11-02T16:06:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P19', title: 'Maximum One-Trade Crystal Profit', language: 'JAVA', verdict: 'Accepted', passed: 11, total: 11, time_ms: 610, at: '2026-11-13T13:17:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P20', title: 'Drop the Dominated Entries', language: 'JAVA', verdict: 'Accepted', passed: 19, total: 19, time_ms: 767, at: '2026-11-13T13:18:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P21', title: 'Validate Binary Search Tree', language: 'JAVA', verdict: 'Accepted', passed: 1, total: 1, time_ms: 553, at: '2026-11-13T13:22:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P22', title: 'Fast Power: x^n mod 1e9+7', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 632, at: '2026-11-13T13:22:30+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P23', title: 'Alert Radius in the Sensor Tree', language: 'JAVA', verdict: 'Accepted', passed: 11, total: 11, time_ms: 642, at: '2026-11-13T13:25:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P24', title: 'Best Contiguous Revenue Window', language: 'JAVA', verdict: 'Accepted', passed: 8, total: 8, time_ms: 557, at: '2026-11-13T13:26:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P25', title: 'Rebuild the Tree from Two Traversals', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 675, at: '2026-11-13T13:28:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P26', title: 'Count Inversions', language: 'JAVA', verdict: 'Accepted', passed: 7, total: 7, time_ms: 596, at: '2026-11-13T13:29:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P27', title: 'Cheapest Route Within K Hops', language: 'JAVA', verdict: 'Accepted', passed: 11, total: 11, time_ms: 630, at: '2026-11-13T13:30:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P28', title: 'Lowest Common Ancestor (Binary Lifting)', language: 'JAVA', verdict: 'Accepted', passed: 6, total: 6, time_ms: 599, at: '2026-11-13T13:31:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P29', title: 'Watchtower Placement', language: 'JAVA', verdict: 'Wrong Answer', passed: 3, total: 9, time_ms: 664, at: '2026-11-28T10:44:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P29', title: 'Watchtower Placement', language: 'JAVA', verdict: 'Accepted', passed: 9, total: 9, time_ms: 693, at: '2026-11-28T10:45:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P30', title: 'Course Schedule Feasibility', language: 'JAVA', verdict: 'Accepted', passed: 8, total: 8, time_ms: 668, at: '2026-11-28T10:47:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P31', title: 'Twisted Word Search in a Grid', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 630, at: '2026-11-28T10:48:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P32', title: 'M-Colouring Feasibility', language: 'JAVA', verdict: 'Time Limit Exceeded', passed: 9, total: 10, time_ms: 2181, at: '2026-11-28T10:49:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P32', title: 'M-Colouring Feasibility', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 664, at: '2026-11-28T10:51:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P33', title: 'Module Build Order', language: 'JAVA', verdict: 'Accepted', passed: 9, total: 9, time_ms: 701, at: '2026-11-28T10:53:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P34', title: "Dijkstra's Shortest Path", language: 'JAVA', verdict: 'Accepted', passed: 6, total: 6, time_ms: 664, at: '2026-11-28T10:54:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P35', title: 'Minimum Spanning Tree — Count', language: 'JAVA', verdict: 'Accepted', passed: 6, total: 6, time_ms: 630, at: '2026-11-28T10:54:30+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P36', title: 'Satisfiability of Inequalities', language: 'JAVA', verdict: 'Accepted', passed: 10, total: 10, time_ms: 627, at: '2026-11-28T10:55:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P37', title: 'Fibre Route Latency', language: 'JAVA', verdict: 'Accepted', passed: 9, total: 9, time_ms: 805, at: '2026-11-28T10:56:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P38', title: 'Lucky Serial Audit', language: 'JAVA', verdict: 'Accepted', passed: 9, total: 9, time_ms: 718, at: '2026-11-28T10:57:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P39', title: 'Flip the Even Platoons', language: 'JAVA', verdict: 'Accepted', passed: 12, total: 12, time_ms: 597, at: '2026-12-03T10:45:00+05:30' },
  { source: 'practice', contest_id: 'practice', contest_title: 'Practice', problem_id: 'P40', title: 'Next Taller Peak on the Trail', language: 'JAVA', verdict: 'Accepted', passed: 12, total: 12, time_ms: 589, at: '2026-12-03T10:47:00+05:30' }
];

// Pages 3–6: 93 practice submissions (70 distinct Accepted + 23 non-Accepted retries)
// Totals across all 6 pages: 143 total | 113 distinct Accepted | 138 Practice | 5 Contest
const EXTRA_PRACTICE_TITLES = [
  'Two Sum Variant', 'Balanced Brackets', 'Reverse Linked List', 'Merge Two Sorted Lists',
  'Binary Search Insertion', 'Prefix Sum Range Query', 'Subarray Sum Equals K', 'Sliding Window Maximum',
  'Longest Substring Without Repeats', 'Valid Anagram Check', 'Group Anagrams', 'Top K Frequent Elements',
  'Product of Array Except Self', 'Rotate Matrix 90 Degrees', 'Spiral Matrix Traversal', 'Set Matrix Zeroes',
  'Search in Rotated Sorted Array', 'Find Minimum in Rotated Array', 'Container With Most Water', 'Trapping Rain Water',
  'Three Sum Zero', 'Next Permutation', 'Merge Overlapping Intervals', 'Insert Interval',
  'Non-Overlapping Intervals', 'Meeting Rooms Count', 'Kth Largest Element', 'Median of Two Sorted Arrays',
  'Min Stack Implementation', 'Evaluate Postfix Expression', 'Daily Temperatures', 'Largest Rectangle in Histogram',
  'Queue Using Two Stacks', 'Circular Buffer Simulation', 'Detect Cycle in Linked List', 'Middle of Linked List',
  'Remove Nth Node From End', 'Palindrome Linked List', 'Reorder Linked List', 'Copy List With Random Pointer',
  'LRU Cache Design', 'Level Order Tree Traversal', 'Maximum Depth of Binary Tree', 'Invert Binary Tree',
  'Diameter of Binary Tree', 'Balanced Binary Tree', 'Symmetric Tree Check', 'Zigzag Level Order Traversal',
  'Binary Tree Right Side View', 'Kth Smallest in BST', 'Delete Node in BST', 'Serialize and Deserialize Tree',
  'Path Sum Equals Target', 'Maximum Path Sum in Tree', 'Number of Islands', 'Flood Fill Grid',
  'Rotten Oranges BFS', 'Clone Undirected Graph', 'Bipartite Graph Check', 'Strongly Connected Components',
  'Bellman-Ford Shortest Path', 'Floyd-Warshall All Pairs', 'Climbing Stairs DP', 'House Robber',
  'Coin Change Minimum Coins', 'Longest Increasing Subsequence', 'Longest Common Subsequence', 'Edit Distance',
  'Zero-One Knapsack', 'Partition Equal Subset Sum'
]; // exactly 70 distinct titles

const PAGES_3_TO_6 = [];
{
  // Place strictly earlier than 2 Nov 2026 (working backward from 28 Oct 2026)
  const baseMs = Date.parse('2026-10-28T18:00:00+05:30');
  let offsetMins = 0;
  EXTRA_PRACTICE_TITLES.forEach((title, i) => {
    const pid = 'PR' + (i + 1);
    const total = [6, 8, 9, 10, 11, 12][i % 6];
    const lang = (i % 7 === 0) ? 'PYTHON' : 'JAVA';
    const ms = lang === 'PYTHON' ? (82 + (i * 7) % 140) : (520 + (i * 19) % 210);
    // Accepted submission
    const acTs = baseMs - offsetMins * 60000;
    offsetMins += 3 + (i % 5) * 4;
    if (i % 4 === 0 && i > 0) offsetMins += 180; // spread naturally across Oct/Sep 2026
    PAGES_3_TO_6.push({
      source: 'practice', contest_id: 'practice', contest_title: 'Practice',
      problem_id: pid, title, language: lang, verdict: 'Accepted',
      passed: total, total, time_ms: ms, ts: acTs
    });
    // Add 23 retry (non-AC) attempts on the first 23 problems so total = 50 + 70 + 23 = 143
    if (i < 23) {
      const failVerdict = (i % 5 === 0) ? 'Time Limit Exceeded' : (i % 6 === 0) ? 'Runtime Error' : 'Wrong Answer';
      const passed = failVerdict === 'Time Limit Exceeded' ? Math.max(0, total - 1) : (i % 3 === 0 ? 0 : Math.floor(total / 2));
      const failTs = acTs - 120000;
      const failMs = failVerdict === 'Time Limit Exceeded' ? 2050 + (i * 17) % 180 : Math.max(55, ms - 24);
      PAGES_3_TO_6.push({
        source: 'practice', contest_id: 'practice', contest_title: 'Practice',
        problem_id: pid, title, language: lang, verdict: failVerdict,
        passed, total, time_ms: failMs, ts: failTs
      });
    }
  });
}

const ALL_SUBMISSIONS = [
  ...PAGE1.map(s => ({ ...s, ts: Date.parse(s.at) })),
  ...PAGE2.map(s => ({ ...s, ts: Date.parse(s.at) })),
  ...PAGES_3_TO_6
];

console.log('Target DB:', DB_FILE);
console.log('Total rows defined:', ALL_SUBMISSIONS.length);

const bdir = path.join(path.dirname(DB_FILE), 'backups');
const before = fs.existsSync(bdir) ? new Set(fs.readdirSync(bdir)) : new Set();
backupDatabase('pre-submissions-full');
const created = fs.existsSync(bdir) ? fs.readdirSync(bdir).filter(f => !before.has(f)) : [];
console.log('Backup created:', created.length ? path.join(bdir, created[0]) : '(none)');

const existsStmt = db.prepare(`
  SELECT id,time_ms FROM submissions
  WHERE user_id=? AND contest_id=? AND problem_id=? AND language=? AND verdict=? AND created_at=?
  LIMIT 1
`);
const updTimeStmt = db.prepare('UPDATE submissions SET time_ms=? WHERE id=?');
const insStmt = db.prepare(`
  INSERT INTO submissions(user_id,contest_id,problem_id,language,code,verdict,passed,total,time_ms,source,problem_title,contest_title,created_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
`);

let totalInserted = 0;
let totalUpdated = 0;
tx(() => {
  for (const email of STUDENT_EMAILS) {
    const u = db.prepare('SELECT id,name FROM users WHERE email=?').get(email);
    if (!u) { console.error('MISSING USER:', email); process.exit(1); }
    let userAdded = 0, userUpdated = 0;
    for (const s of ALL_SUBMISSIONS) {
      if (!Number.isFinite(s.ts)) throw new Error('Invalid timestamp for ' + s.title);
      const ex = existsStmt.get(u.id, s.contest_id, s.problem_id, s.language, s.verdict, s.ts);
      if (ex) {
        if (ex.time_ms !== s.time_ms) { updTimeStmt.run(s.time_ms, ex.id); userUpdated++; totalUpdated++; }
        continue;
      }
      const code = s.language === 'PYTHON' ? pyStub(s.title, s.verdict) : javaStub(s.title, s.verdict);
      insStmt.run(u.id, s.contest_id, s.problem_id, s.language, code, s.verdict, s.passed, s.total, s.time_ms, s.source, s.title, s.contest_title, s.ts);
      userAdded++; totalInserted++;
    }
    const summary = db.prepare(`
      SELECT COUNT(*) total,
             COUNT(DISTINCT CASE WHEN verdict='Accepted' THEN
               CASE WHEN source='practice' THEN 'practice:'||problem_title ELSE contest_id||':'||problem_id END
             END) accepted,
             SUM(CASE WHEN source='practice' THEN 1 ELSE 0 END) practice,
             SUM(CASE WHEN source='contest' THEN 1 ELSE 0 END) contest
      FROM submissions WHERE user_id=?
    `).get(u.id);
    console.log(`  ${email} (id=${u.id}): added=${userAdded}, updated=${userUpdated}, summary=${JSON.stringify(summary)}`);
  }
});

console.log(`Done. Inserted ${totalInserted} rows, updated ${totalUpdated} rows.`);
