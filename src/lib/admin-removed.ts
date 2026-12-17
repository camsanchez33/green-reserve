// Admin Team Remove (#779, Cam 2026-12-17: "need to be able to delete the employees on admin"). A removed admin
// login keeps its row, so the audit log and everything else that points at the person still shows their name, but
// its address is freed the way the course dashboard's Team does it (lib/team.ts removedEmail): the row's email
// becomes `<email>#removed:<id>`. That stored address IS the mark of a removed login; there is no column for it.
// No sign-in, forgot-password or add ever matches it by the real address, so the same person can be added afresh
// (a new row), and the removed row is never turned back on.
//
// Client-safe: no Node or Prisma. The write itself is removeLogin() in lib/admin-team.ts.

export const ADMIN_REMOVED_MARK = '#removed:';

/** What a removed login's row holds in place of its address. */
export const removedAdminEmail = (email: string, id: string) => `${email}${ADMIN_REMOVED_MARK}${id}`;

/** Was this login removed? Every door treats a removed row exactly as no row at all. */
export const isRemovedAdmin = (a: { email: string }) => a.email.includes(ADMIN_REMOVED_MARK);

/** Spread into an AdminUser `where` wherever admins are listed or counted: removed logins are left out. */
export const NOT_REMOVED = { email: { not: { contains: ADMIN_REMOVED_MARK } } } as const;
