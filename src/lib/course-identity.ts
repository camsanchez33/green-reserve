// COURSE-IDENTITY (Cam 2026-12-07: "shouldnt be waiting on green reserve and i cant even change it from where i am"):
// a course's name, full address (street, city, state, ZIP), time zone and phone are edited directly — by the course
// owner from Settings and setup (/api/operator/settings) and by admin (manager+, Courses area) from the course page
// and the Pipeline course view (/api/admin/course-settings). There is no "ask GreenReserve" step any more (SD-8's
// read-only rows are gone). Instead every name or address change is recorded with its old and new value
// (CourseSettingChange for the course's own logins, the admin audit log for admin), and both show in the admin
// course feed's Changes, so a bad change can be spotted and put back.
//
// The booking link (Course.slug) follows the name only while the course has never gone live
// (Course.firstWentLiveAt null): after that, links are out in the wild and the slug never changes.
// Pure and client-safe (the address popup uses US_STATES); the write transaction's slug read is lib/course-identity-db.
/** A course name as a URL slug: lower case, runs of anything else become one hyphen, none at either end. */
export const slugFromName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The fields this rule covers. Name and address are the course owner's alone on the course side. */
export const NAME_ADDRESS_FIELDS = ['name', 'address', 'city', 'state', 'zipCode'] as const;
export type NameAddressField = typeof NAME_ADDRESS_FIELDS[number];
export const IDENTITY_FIELDS = [...NAME_ADDRESS_FIELDS, 'timezone', 'phone'] as const;

/** US states, DC and the territories a course could be in, by their two-letter code. */
export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI',
  'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'PR', 'GU', 'VI',
] as const;

const ZIP = /^\d{5}(-\d{4})?$/;

/**
 * Checks the name and address fields present in a patch, trimmed. Name can't be blank; a state is a two-letter
 * code; a ZIP is 12345 or 12345-6789. Street and city may be cleared here (the setup's Course basics page then asks for
 * them again); checkAddressChange refuses that once the course is live or has sales tax on. Fields not in the patch, or sent unchanged from `current`, are left alone. Returns the cleaned values or the refusal in plain words.
 */
export function checkNameAddress(patch: Record<string, unknown>, current?: Partial<Record<NameAddressField, string | null>> | null): { ok: true; data: Partial<Record<NameAddressField, string>> } | { ok: false; error: string } {
  const data: Partial<Record<NameAddressField, string>> = {};
  for (const k of NAME_ADDRESS_FIELDS) {
    if (!(k in patch)) continue;
    const v = patch[k];
    // A form that sends the whole course back sends these unchanged: an unchanged value is never re-checked, so an
    // older stored value (a state written out in full) can't make an unrelated save fail.
    if (current && String(v ?? '') === String(current[k] ?? '')) continue;
    if (v != null && typeof v !== 'string') return { ok: false, error: 'Send the name and address as text.' };
    data[k] = String(v ?? '').replace(/\s+/g, ' ').trim();
  }
  if ('name' in data && !data.name) return { ok: false, error: 'The course needs a name.' };
  if ((data.name ?? '').length > 120) return { ok: false, error: 'Keep the name under 120 characters.' };
  if ((data.address ?? '').length > 200) return { ok: false, error: 'Keep the street address under 200 characters.' };
  if ((data.city ?? '').length > 100) return { ok: false, error: 'Keep the city under 100 characters.' };
  if ('state' in data) {
    data.state = data.state!.toUpperCase();
    if (data.state && !(US_STATES as readonly string[]).includes(data.state)) return { ok: false, error: 'Pick the state from the list.' };
  }
  if ('zipCode' in data && data.zipCode && !ZIP.test(data.zipCode)) return { ok: false, error: 'The ZIP code is 5 digits (or 5 + 4).' };
  return { ok: true, data };
}

/** What changed, as CourseSettingChange rows (before/after as text). Unchanged fields write nothing. */
export function identityChanges(before: Record<string, unknown>, after: Record<string, unknown>, fields: readonly string[] = IDENTITY_FIELDS): { field: string; before: string; after: string }[] {
  return fields
    .filter(f => f in after && String(before[f] ?? '') !== String(after[f] ?? ''))
    .map(f => ({ field: f, before: String(before[f] ?? '').slice(0, 300), after: String(after[f] ?? '').slice(0, 300) }));
}

/**
 * The slug a renamed course should have, or null to keep the one it has. Only before the course has ever gone live
 * (firstWentLiveAt null) and while it is not live now (`active`; a course switched on without the stamp has links
 * out too), and only when the name's slug differs. `taken` says whether another course holds a slug;
 * a taken one gets the same 6-hex suffix new courses get (uniqueCourseSlug), passed in as `suffix`.
 */
export function slugForRename(c: { slug: string; firstWentLiveAt: Date | null; active: boolean }, newName: string, taken: boolean, suffix: string): string | null {
  if (c.firstWentLiveAt || c.active) return null;
  const base = slugFromName(newName);
  if (!base || base === c.slug || (c.slug.startsWith(`${base}-`) && /^[0-9a-f]{6}$/.test(c.slug.slice(base.length + 1)))) return null;
  return taken ? `${base}-${suffix}` : base;
}


/** The sentence the owner confirms when sales tax is on and the address's state or ZIP changes. */
export const TAX_ADDRESS_NOTICE = 'Sales tax at your register will use the new address. If it’s in a state you haven’t registered in, set that up under Payments → Sales tax.';
/** What the client sends back as `confirmTaxAddress` to confirm: the very state and ZIP being saved, so a confirm
 *  for one address never passes a different one. */
export const taxAddressKey = (state: unknown, zipCode: unknown) => `${String(state ?? '').trim().toUpperCase()} ${String(zipCode ?? '').trim()}`;

export type AddressFacts = { address: string | null; city: string | null; state: string | null; zipCode: string | null; active: boolean; firstWentLiveAt: Date | null; shopTaxOn: boolean };

/**
 * COURSE-IDENTITY, sales tax (Build's ruling 2026-12-07, awaiting Cam): the course's address is the place of sale for
 * register sales tax, read live at every sale (lib/sales-tax quoteShopTax), and a live course's address is on its
 * booking page. So an address change (`changes`: checkNameAddress's cleaned, actually-changed fields) is refused when
 * - it would leave street, city, state or ZIP blank on a course that is live, has ever been live, or has sales tax on
 *   (400); or
 * - sales tax is on, the state or ZIP changes, and the client hasn't confirmed this very address
 *   (`confirm` !== taxAddressKey of the new state and ZIP): 409 with TAX_ADDRESS_NOTICE and `confirm: 'taxAddress'`.
 * A patch that changes no address field is never refused (an older incomplete address can't block other saves).
 */
export function checkAddressChange(cur: AddressFacts, changes: Partial<Record<NameAddressField, string>>, confirm: unknown): { ok: true } | { ok: false; status: 400 | 409; error: string; confirm?: 'taxAddress' } {
  const keys = (['address', 'city', 'state', 'zipCode'] as const).filter(k => k in changes);
  if (!keys.length) return { ok: true };
  const next = { address: cur.address ?? '', city: cur.city ?? '', state: cur.state ?? '', zipCode: cur.zipCode ?? '', ...Object.fromEntries(keys.map(k => [k, changes[k] ?? ''])) };
  const whole = !!(next.address.trim() && next.city.trim() && next.state.trim() && next.zipCode.trim());
  if (!whole && cur.shopTaxOn) return { ok: false, status: 400, error: 'Sales tax at your register uses this address, so it needs the street, city, state and ZIP.' };
  if (!whole && (cur.active || cur.firstWentLiveAt)) return { ok: false, status: 400, error: 'A live course needs its full address: street, city, state and ZIP.' };
  if (cur.shopTaxOn && (keys.includes('state') || keys.includes('zipCode')) && confirm !== taxAddressKey(next.state, next.zipCode)) {
    return { ok: false, status: 409, error: TAX_ADDRESS_NOTICE, confirm: 'taxAddress' };
  }
  return { ok: true };
}
