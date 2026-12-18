// Admin Team (#769, Cam 2026-12-17: "they need to be sent a setup email"): the words of the setup email an
// admin employee gets when the owner adds them, in one place, so the Add dialog's preview and the email itself can
// never say different things (the course Team's lib/team-welcome.ts does the same). Also the three roles the owner
// gives, in plain words: the Team page's tiles and the email read the same list. Client-safe: no Node or Prisma.
import { ADMIN_EMAIL } from './contact';
import { ADMIN_AREAS, ALL_AREAS, isAdminArea } from './admin-areas';

/** The three roles the owner gives (the mockup's tiles), what each can do. The owner role is shown, never given here. */
export const ADMIN_TEAM_ROLES = [
  { value: 'manager', label: 'Manager', desc: 'Does everything in their areas: changes and sends.' },
  { value: 'support', label: 'Support', desc: 'Reads everything in their areas, answers messages, takes problems. No settings or deletes.' },
  { value: 'viewer', label: 'Viewer', desc: 'Read-only, and only Pipeline and the Courses list.' },
] as const;

export function adminRoleLabel(role: string): string {
  if (role === 'owner') return 'Owner';
  return ADMIN_TEAM_ROLES.find(r => r.value === role)?.label ?? role;
}

/** How long the setup email's set-your-password link works, and the owner's reset link. */
export const SETUP_LINK_HOURS = 48;
export const SETUP_LINK_TTL = '48h' as const;
export const RESET_LINK_HOURS = 1;
export const RESET_LINK_TTL = '1h' as const;

export const PERSON_NAME_MAX = 120;
export const PERSON_EMAIL_MAX = 200;

export interface AdminSetupInput {
  /** The new person's name and the address the email goes to (also their sign-in). */
  personName: string;
  personEmail: string;
  /** The owner who added them. */
  ownerName: string;
  role: string;
  /** The areas ticked for them; null = never set (every area their role reaches). */
  areas: readonly string[] | null;
}

export interface AdminSetupParts {
  subject: string;
  preheader: string;
  line: string;
  intro: string;
  rows: { label: string; value: string }[];
  button: string;
  after: string[];
}

const first = (full: string) => (full || '').trim().split(/\s+/)[0] || '';

/** What a Viewer login reaches whatever is ticked for it (lib/admin-roles VIEWER_PLUS: Pipeline and the Courses list). */
export const VIEWER_AREAS: readonly string[] = ['pipeline', 'courses'];

const listed = (labels: string[]) => (labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`);

/**
 * "Pipeline, Courses and Messages" · "Every area" · "Home and your own profile only". Only what the person can
 * really open: a Viewer's role stops at Pipeline and the Courses list, so nothing else ticked for them is named
 * (the email never promises an area the role line beside it rules out).
 */
export function areasSentence(role: string, areas: readonly string[] | null): string {
  if (role === 'owner') return 'Everything';
  if (role === 'viewer') {
    const open = VIEWER_AREAS.filter(k => areas === null || areas.includes(k)).map(k => (k === 'courses' ? 'the Courses list' : 'Pipeline'));
    if (open.length === 0) return 'Home and your own profile only';
    const s = listed(open);
    return s[0].toUpperCase() + s.slice(1);
  }
  if (areas === null) return 'Every area your role reaches';
  const labels = ALL_AREAS.filter(k => areas.includes(k) && isAdminArea(k)).map(k => ADMIN_AREAS.find(a => a.key === k)?.label ?? k);
  if (labels.length === 0) return 'Home and your own profile only';
  if (labels.length === ALL_AREAS.length) return 'Every area';
  return listed(labels);
}

/** Where they sign in afterwards, as the email shows it and as its full link. The owner's door is its own. */
export function adminSignInPath(role: string): string {
  return role === 'owner' ? '/admin/cam' : '/admin';
}

export function adminSetupParts(d: AdminSetupInput, site: string): AdminSetupParts {
  const hasOwner = !!d.ownerName.trim();
  const owner = hasOwner ? d.ownerName.trim() : 'The owner';
  const ownerFirst = hasOwner ? first(d.ownerName) : 'the owner';
  const role = ADMIN_TEAM_ROLES.find(r => r.value === d.role);
  const label = adminRoleLabel(d.role);
  const signIn = `${site.replace(/^https?:\/\//, '')}${adminSignInPath(d.role)}`;
  const hi = first(d.personName);
  return {
    subject: `${hasOwner ? ownerFirst : 'The owner'} added you to the GreenReserve admin`,
    preheader: 'Set your password to get started.',
    line: 'You’ve been added to the GreenReserve admin.',
    intro: `${hi ? `Hi ${hi}. ` : ''}${owner} added you to the GreenReserve admin as ${label}. Set your password with the button below. After that you sign in at ${signIn} with this email address (${d.personEmail}).`,
    rows: [
      { label: 'Added by', value: owner },
      { label: 'Your role', value: label },
      // The tile's own words, so the person reads what the owner picked.
      ...(role ? [{ label: `A ${label} login`, value: role.desc }] : []),
      { label: 'You can open', value: areasSentence(d.role, d.areas) },
      { label: 'Sign in at', value: signIn },
      { label: 'Link works for', value: `${SETUP_LINK_HOURS} hours, once` },
    ],
    button: 'Set your password',
    after: [
      `The link works once, for ${SETUP_LINK_HOURS} hours. If it has run out, ask ${ownerFirst} to send it again.`,
      `Didn’t expect this? Reply to this email or write to ${ADMIN_EMAIL}.`,
    ],
  };
}
