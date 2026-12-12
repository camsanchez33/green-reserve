#!/usr/bin/env node
// Archived 2026-12-12 (WORKFLOW-2): retired with tree/Wants.md. Do not run; kept for history.
// scripts/send-wants.mjs — sends what Cam typed in the Obsidian vault (tree/) to Build. (Cam 2026-12-09, AGENT-TREE.)
//
//   node scripts/send-wants.mjs            send
//   node scripts/send-wants.mjs --dry-run  show what would be sent, change nothing
//
// It reads every note under tree/ that differs from the last commit (Cam's lines go in tree/Wants.md, Cam 2026-12-10),
// takes ONLY the wants box (<!-- wants --> … <!-- /wants -->) and the "Notes" box (<!-- hand --> … <!-- /hand -->) from your copy, and puts them
// into the committed version of the note. Anything typed elsewhere in a note is not sent (the generator rewrites
// those parts). It commits that on a new branch cam-wants/<date-time> and pushes it, without switching branches and
// without touching main. Once the push works, the sent notes are put back to the committed version so `git pull`
// stays clean; your text comes back into the notes when Build picks it up and that change is merged.
// It never pushes to main, never force-pushes, and sends nothing if the push fails.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry-run');
const git = (args, opts = {}) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opts });
const lf = (s) => s.replace(/\r\n?/g, '\n');

function box(text, name) {
  const re = new RegExp(`^<!-- ${name} -->\\n([\\s\\S]*?)\\n<!-- \\/${name} -->$`, 'm');
  const m = lf(text).match(re);
  return m ? m[1] : null;
}
function setBox(text, name, value) {
  const re = new RegExp(`^<!-- ${name} -->\\n[\\s\\S]*?\\n<!-- \\/${name} -->$`, 'm');
  return text.replace(re, () => `<!-- ${name} -->\n${value}\n<!-- /${name} -->`);
}

// Changed .md files under tree/ (modified only: a new or deleted note is not a "want").
const changed = git(['diff', '--name-only', '-z', 'HEAD', '--', 'tree'])
  .split('\0').filter((p) => p.endsWith('.md'));
const sends = []; const skipped = [];
for (const rel of changed) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) { skipped.push(`${rel} (deleted on your side; not sent)`); continue; }
  let committed;
  try { committed = git(['show', `HEAD:${rel}`]); } catch { skipped.push(`${rel} (a new note; not sent)`); continue; }
  const mine = lf(fs.readFileSync(abs, 'utf8'));
  let next = committed; const parts = [];
  for (const name of ['wants', 'hand']) {
    const a = box(committed, name); const b = box(mine, name);
    if (a === null || b === null) continue;
    if (a !== b) { next = setBox(next, name, b); parts.push(name === 'wants' ? 'Cam wants' : 'Notes'); }
  }
  if (!parts.length) { skipped.push(`${rel} (changed outside the Cam wants and Notes boxes; not sent. Undo it with: git checkout -- "${rel}")`); continue; }
  sends.push({ rel, next, parts, wants: box(next, 'wants') });
}

for (const s of skipped) console.log(`skip  ${s}`);
if (!sends.length) { console.log('Nothing to send: no Cam wants or Notes box was changed.'); process.exit(0); }
for (const s of sends) {
  console.log(`send  ${s.rel}  (${s.parts.join(', ')})`);
  if (s.parts.includes('Cam wants')) for (const line of s.wants.split('\n')) if (line.trim()) console.log(`        ${line}`);
}
if (DRY) { console.log('Dry run: nothing sent.'); process.exit(0); }

// Build the commit in a private index, so your own checkout, branch and staged files are left alone.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-wants-'));
const env = { ...process.env, GIT_INDEX_FILE: path.join(tmp, 'index') };
let commit;
try {
  git(['read-tree', 'HEAD'], { env });
  for (const s of sends) {
    const sha = git(['hash-object', '-w', '--no-filters', '--stdin'], { input: s.next }).trim();
    git(['update-index', '--cacheinfo', `100644,${sha},${s.rel}`], { env });
  }
  const tree = git(['write-tree'], { env }).trim();
  const msg = `Cam wants: ${sends.map((s) => path.posix.basename(s.rel, '.md')).join(', ')}\n\nSent with scripts/send-wants.mjs. Build reads this branch, turns each line into a job, then deletes it.\n`;
  commit = git(['commit-tree', tree, '-p', 'HEAD'], { input: msg }).trim();
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
const branch = `cam-wants/${stamp}`;
try {
  execFileSync('git', ['push', 'origin', `${commit}:refs/heads/${branch}`], { cwd: ROOT, stdio: 'inherit' });
} catch {
  console.log('\nThe push did not go through, so nothing was sent and your notes are untouched. Check your connection or git sign-in, then run it again.');
  process.exit(1);
}
// Sent: put those notes back to the committed version, so the next `git pull` has nothing in the way.
git(['checkout', 'HEAD', '--', ...sends.map((s) => s.rel)]);
console.log(`\nSent to Build on branch ${branch}. Tell Build "wants sent". Your Wants box is empty again; the lines are with Build.`);
