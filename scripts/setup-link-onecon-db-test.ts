// Onboarding v2 PR 2 re-review: Send again and remind hold an advisory lock in a transaction (withSetupLinkLock,
// lib/setup-link). Everything inside it must run on that transaction's connection: with ?connection_limit=1 (the
// setting src/lib/prisma.ts recommends per lambda) a statement on the global client inside the lock waits for the
// one connection the lock holds, until the pool times out (P2024). This runs the admin route on a one-connection
// client — single presses and overlapping ones — and checks they all finish and leave the newest link working.
// Real database; Resend is stubbed. Run: npx tsx scripts/setup-link-onecon-db-test.ts
import { PrismaClient } from '@prisma/client';

// The one-connection client becomes the app's client: src/lib/prisma reuses globalThis.prisma when it is set.
const url = new URL(process.env.DATABASE_URL || '');
url.searchParams.set('connection_limit', '1');
url.searchParams.set('pool_timeout', '10');
const one = new PrismaClient({ datasources: { db: { url: url.toString() } } });
(globalThis as unknown as { prisma: PrismaClient }).prisma = one;

let jar: Record<string, string> = {};
/* eslint-disable @typescript-eslint/no-require-imports */
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar,
  set: () => {},
});
const sent: { to: string; text: string }[] = [];
require('resend').Resend = class { emails = { send: async (o: { to: string; text: string }) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

// Loaded only now, so they pick up the one-connection client and the stubs above.
const { prisma } = require('../src/lib/prisma') as typeof import('../src/lib/prisma');
const { signAdminToken } = require('../src/lib/admin-session') as typeof import('../src/lib/admin-session');
const { setupV2Switch } = require('../src/lib/onboarding-switch') as typeof import('../src/lib/onboarding-switch');
const { NextRequest } = require('next/server') as typeof import('next/server');
const { POST } = require('../src/app/api/admin/course-setup/route') as typeof import('../src/app/api/admin/course-setup/route');
/* eslint-enable @typescript-eslint/no-require-imports */

const TAG = 'setuplinkonecon';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const post = (body: unknown) => POST(new NextRequest('http://localhost/api/admin/course-setup', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), undefined as never);
const withTimeout = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<'timeout'>(r => setTimeout(() => r('timeout'), ms))]);

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.sentMessage.deleteMany({ where: { courseId: { in: ids } } }).catch(() => {});
  await prisma.adminAuditLog.deleteMany({ where: { actorName: `${TAG} admin` } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  ok('the app’s client is the one-connection client', prisma === one);
  await cleanup();
  setupV2Switch.isOn = () => true;
  const admin = await prisma.adminUser.create({ data: { name: `${TAG} admin`, email: `${TAG}+admin@t.local`, passwordHash: 'x', role: 'manager', active: true } });
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 }) };
  const op = await prisma.courseOperator.create({ data: { name: 'One Owner', email: `${TAG}+owner@t.local`, password: 'x' } });
  const c = await prisma.course.create({ data: { name: 'One GC', slug: `${TAG}-one`, operatorId: op.id, setup: { create: {} } } });

  const single = await withTimeout(post({ action: 'resend', courseId: c.id }), 20_000);
  ok('Send again finishes on one connection', single !== 'timeout' && single.status === 200, single === 'timeout' ? 'timeout' : single.status);
  const both = await withTimeout(Promise.all([post({ action: 'resend', courseId: c.id }), post({ action: 'remind', courseId: c.id })]), 40_000);
  ok('Send again overlapping a reminder both finish on one connection', both !== 'timeout' && both.every(r => r.status === 200), both === 'timeout' ? 'timeout' : both.map(r => r.status));
  const live = await prisma.setupLink.findMany({ where: { courseId: c.id, usedAt: null, revokedAt: null }, select: { id: true } });
  const newest = await prisma.setupLink.findFirst({ where: { courseId: c.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } });
  ok('…and exactly the newest link is left working', live.length === 1 && live[0].id === newest?.id, live);
  ok('three emails went', sent.length === 3, sent.length);

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.error(`setup-link-onecon: ${failed} failed`); process.exit(1); }
  console.log('setup-link-onecon: all passed');
  process.exit(0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
