// ONE-COLOUR: read side. A course whose accent is set but whose stored brandColor is stale gets the preset hex from
// GET /api/operator/courses and GET /api/operator/settings (the rail, the setup band and the settings form read these);
// a course with no accent keeps its brandColor.   DATABASE_URL=… DIRECT_URL=… npx tsx scripts/one-colour-routes-db-test.ts
let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar,
  set: () => {},
});
import { prisma } from '../src/lib/prisma';
import { signToken } from '../src/lib/auth';
import { GET as coursesGET } from '../src/app/api/operator/courses/route';
import { GET as settingsGET } from '../src/app/api/operator/settings/route';

let failed = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) { failed++; if (extra !== undefined) console.log('   ', extra); } };
const TAG = `onecolour-${Date.now()}`;

async function cleanup() {
  await prisma.course.deleteMany({ where: { slug: { startsWith: 'onecolour-' } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: 'onecolour-' } } });
}

async function main() {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'Pat', email: `${TAG}@t.local`, password: 'x' } });
  const course = await prisma.course.create({ data: { name: 'One Colour GC', slug: TAG, operatorId: op.id, address: '1 Main', city: 'X', state: 'NJ', zipCode: '07001', holes: 18, timezone: 'America/New_York', brandColor: '#123456', bookingAccent: 'blue' } as never });
  jar = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: op.sessionVersion }) };

  const c1 = await (await coursesGET()).json();
  ok('GET courses: accent blue with a stale brandColor returns the preset hex', c1.brandColor === '#1D4ED8', c1.brandColor);
  const s1 = await (await settingsGET()).json();
  ok('GET settings: the same', s1.brandColor === '#1D4ED8', s1.brandColor);

  await prisma.course.update({ where: { id: course.id }, data: { bookingAccent: null } });
  const c2 = await (await coursesGET()).json();
  const s2 = await (await settingsGET()).json();
  ok('no accent yet: both keep the stored brandColor', c2.brandColor === '#123456' && s2.brandColor === '#123456', [c2.brandColor, s2.brandColor]);
  await cleanup();
}
main().then(async () => { await prisma.$disconnect(); console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`); if (failed) process.exit(1); })
  .catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
