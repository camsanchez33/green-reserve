'use client';
// SETTINGS-6: Your course — Name and location, Booking Page, Facilities. Every field the old "Your course",
// "Course layout" and "Facilities" sections had is a row here; see the PR for where each went.
// COURSE-IDENTITY (Cam 2026-12-07): the owner edits the name, full address, time zone and phone right here (in
// Settings and setup's Course basics); there is no "ask GreenReserve" step. AMENITIES-2 (same day): Amenities is a
// short structured form (lib/facilities), with the range buckets under Driving range.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { downscaleImage } from '@/lib/image-resize';
import { US_TIMEZONES } from '@/lib/course-time';
import { amenityGroups, amenitiesFrom, amenityPatch, AMENITY_GROUPS, OTHER_MAX, RANGE_CHOICES, WALKING_WORDS, type Amenities, type FacilityFields, type GettingAround, type RangeKind, type YesNoKey } from '@/lib/facilities';
import { US_STATES, TAX_ADDRESS_NOTICE, taxAddressKey } from '@/lib/course-identity';
import { askBirdie, useBirdieReady } from '@/lib/birdie/ask';
import { toast } from '@/components/dashboard/Toast';
import { ImageUpload } from '@/components/dashboard/ImageUpload';
import CourseLayoutTab from '@/components/dashboard/CourseLayoutTab';
import { RangeBuckets, type RangeBucket } from './RangeBuckets';
import { BookingLookRow, BookingLookPopup } from './BookingLookSetting';
import { BookingPagePreview } from './BookingPagePreview';
import { BookingPageSetup, PAGE_HELP, type LookPop } from './BookingPageSetup';
import { uploadWithProgress, uploadErrorText, UploadProgress } from '@/components/dashboard/upload';
import { type Ctx, type Course, Group, Row, Muted, EditPopup, Field, FIELD, TextEdit, LINK, plural } from './ui';
import { SetupSwitch } from '@/components/dashboard/setup/SetupSwitch';

type Photo = { id: string; url: string; sortOrder: number };
const s = (v: unknown) => (v == null ? '' : String(v));
/** The brand colour picker's default (the course has none yet). */
const DEFAULT_COLOUR = '#173B2A';
/** The course's amenities in golfers' words, flat (the row's summary and the description assistant's facts). */
export const facilityPreview = (f: Course) => amenityGroups(f as FacilityFields, (f.gettingAround as GettingAround) ?? null).flatMap(g => g.items);
/** The fields the Amenities form saves (lib/facilities amenityPatch) plus the range-balls flag it keeps in step. */
export const FACILITY_FIELDS = Object.keys(amenityPatch(amenitiesFrom({}))).concat('rangeBallsFree');

type Pop = '' | 'name' | 'address' | 'tz' | 'phone' | 'look' | 'logo' | 'colour' | 'bookLook' | 'hero' | 'photos' | 'desc' | 'type' | 'year' | 'web' | 'gift' | 'dress' | 'layout' | 'amen';

/** The full address: street, city, state and ZIP, saved together (the settings route checks and records them). */
function AddressPopup({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const f = ctx.form;
  const [a, setA] = useState({ address: s(f.address), city: s(f.city), state: s(f.state).toUpperCase(), zipCode: s(f.zipCode) });
  const set = (k: keyof typeof a) => (e: { target: { value: string } }) => setA(x => ({ ...x, [k]: e.target.value }));
  const whole = !!(a.address.trim() && a.city.trim() && a.state && a.zipCode.trim());
  // Sales tax on: the register taxes each sale at this address, so a new state or ZIP is confirmed by the owner
  // first (the settings route refuses it without the confirm, 409).
  // `asked`: the route asked for the confirm although this page's copy didn't show sales tax on (an older copy).
  const [asked, setAsked] = useState(false);
  const taxMoves = (f.shopTaxOn === true || asked) && (a.state !== s(f.state).toUpperCase() || a.zipCode.trim() !== s(f.zipCode).trim());
  const [agreed, setAgreed] = useState(false);
  async function save() {
    const e = await ctx.save(taxMoves && agreed ? { ...a, confirmTaxAddress: taxAddressKey(a.state, a.zipCode) } : a);
    if (e === TAX_ADDRESS_NOTICE && !asked) { setAsked(true); setAgreed(false); return 'Confirm the new address for sales tax, then save.'; }
    return e;
  }
  return (
    <EditPopup title="Address" hint="Used for directions and to find courses near a golfer." onClose={onClose} canSave={whole && (!taxMoves || agreed)}
      onSave={save}>
      <Field label="Street address"><input value={a.address} onChange={set('address')} autoComplete="street-address" maxLength={200} className={FIELD} autoFocus /></Field>
      <Field label="City"><input value={a.city} onChange={set('city')} autoComplete="address-level2" maxLength={100} className={FIELD} /></Field>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <Field label="State">
          <select value={a.state} onChange={set('state')} autoComplete="address-level1" className={FIELD}>
            <option value="" disabled />
            {US_STATES.map(st => <option key={st} value={st}>{st}</option>)}
          </select>
        </Field>
        <Field label="ZIP code"><input value={a.zipCode} onChange={set('zipCode')} inputMode="numeric" autoComplete="postal-code" maxLength={10} className={FIELD} /></Field>
      </div>
      {taxMoves && (
        <label className="flex items-start gap-2.5 text-[13px] text-ink">
          <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-[3px]" />
          <span>{TAX_ADDRESS_NOTICE}</span>
        </label>
      )}
    </EditPopup>
  );
}

/** Logo and colour. Settings shows both in one popup; the setup page opens each part from its own row. */
function LookPopup({ ctx, part, onClose }: { ctx: Ctx; part?: 'logo' | 'colour'; onClose: () => void }) {
  const f = ctx.form;
  const [color, setColor] = useState(s(f.brandColor) || DEFAULT_COLOUR);
  const logo = <div data-setup="logo"><ImageUpload label="Your logo" kind="logo" value={s(f.logoUrl)} onUploaded={url => ctx.merge({ logoUrl: url })} hint={`${PAGE_HELP.logo} Max 8MB. Saves on upload.`} /></div>;
  if (part === 'logo') return <EditPopup title="Logo" onClose={onClose}>{logo}</EditPopup>;
  return (
    <EditPopup title={part === 'colour' ? 'Colour' : 'Logo and colour'} size="lg" onClose={onClose} onSave={() => ctx.save({ brandColor: color })}
      hint="Receipts, emails, your dashboard; your booking page until its look is set.">
      {!part && logo}
      <Field label="Your colour">
        <span className="flex items-center gap-2">
          <input type="color" value={color} onChange={e => setColor(e.target.value)} aria-label="Pick a colour" className="w-10 h-10 rounded-full border border-line cursor-pointer p-0.5 bg-paper" />
          <input value={color} onChange={e => setColor(e.target.value)} maxLength={7} aria-label="Colour code" className={FIELD + ' !w-32 font-mono'} />
        </span>
      </Field>
      <BookingPagePreview form={f} brandColor={color} fallback={DEFAULT_COLOUR} detailsOnly={part === 'colour'} />
    </EditPopup>
  );
}

function PhotosPopup({ photos, setPhotos, onClose }: { photos: Photo[]; setPhotos: (fn: (p: Photo[]) => Photo[]) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  async function upload(file: File | null) {
    if (!file) return;
    setBusy(true); setErr(''); setPct(0);
    const fd = new FormData();
    fd.append('file', await downscaleImage(file));
    // Success only with the new photo's id and url (upload-core checks both are non-empty strings).
    const r = await uploadWithProgress('/api/operator/photos', fd, setPct, { need: ['id', 'url'] });
    if (r.ok) setPhotos(ps => [...ps, { id: r.data.id as string, url: r.data.url as string, sortOrder: Number(r.data.sortOrder ?? ps.length) }]);
    else setErr(uploadErrorText(r));
    setPct(null); setBusy(false);
  }
  async function remove(id: string) {
    setErr('');
    const r = await dfetch(`/api/operator/photos/${id}`, { method: 'DELETE' });
    if (r.ok) setPhotos(ps => ps.filter(p => p.id !== id)); else setErr('Could not remove that photo — try again.');
  }
  return (
    <EditPopup title="Photos" size="lg" onClose={onClose} hint={`${PAGE_HELP.photos} Each saves on upload.`}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {photos.map(p => (
          <div key={p.id} className="relative aspect-video rounded-md overflow-hidden border border-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" className="w-full h-full object-cover" />
            <button type="button" onClick={() => remove(p.id)} aria-label="Remove this photo" title="Remove this photo"
              className="absolute top-1.5 right-1.5 w-8 h-8 grid place-items-center rounded-md bg-black/60 text-white hover:bg-bad"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
          </div>
        ))}
        {photos.length < 8 && (
          <label className={'aspect-video rounded-md border-2 border-dashed border-line flex items-center justify-center cursor-pointer hover:border-ink-muted ' + (busy ? 'opacity-50 pointer-events-none' : '')}>
            <span className="text-[12.5px] text-ink-muted">{busy ? 'Uploading…' : 'Add photo'}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={e => upload(e.target.files?.[0] ?? null)} />
          </label>
        )}
      </div>
      {pct !== null && <UploadProgress pct={pct} />}
      <p className="text-[12px] text-ink-muted">{photos.length} of 8 · JPEG, PNG or WebP · large photos are resized</p>
      {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
    </EditPopup>
  );
}

function DescriptionPopup({ ctx, facilities, onClose }: { ctx: Ctx; facilities: string[]; onClose: () => void }) {
  const f = ctx.form;
  const [v, setV] = useState(s(f.description));
  const birdieOn = useBirdieReady();
  // Cam 2026-10-19: the assistant helps write it. It gets only the course's own facts and drafts; nothing is saved
  // until the owner confirms its card (the page picks the saved text up from APPLIED_EVENT).
  function ask() {
    const facts = [
      `${s(f.name)}${f.city ? `, ${f.city}, ${f.state}` : ''}`,
      `${f.type === 'private' ? 'Private' : 'Public'} course${f.holes ? `, ${f.holes} holes` : ''}${f.par ? `, par ${f.par}` : ''}${f.establishedYear ? `, opened ${f.establishedYear}` : ''}`,
      facilities.length ? `Facilities: ${facilities.join('; ')}` : '',
    ].filter(Boolean).join('\n');
    const intro = 'Draft the description for our booking page — 3 to 5 sentences, friendly and plain. Use only these facts, and ask me for anything else you want to say:\n';
    const cur = v.trim();
    const room = 1500 - intro.length - facts.length - 25;
    const line = cur && room > 80 ? `\nCurrent description: ${cur.length > room ? cur.slice(0, room - 1) + '…' : cur}` : '';
    askBirdie(`${intro}${facts}${line}`.slice(0, 1500));
    onClose();
  }
  return (
    <EditPopup title="Description" hint="The paragraph under your name: history, signature holes, views." onClose={onClose} onSave={() => ctx.save({ description: v })}>
      <Field label="Description"><textarea value={v} onChange={e => setV(e.target.value)} rows={5} className={FIELD + ' resize-y'} autoFocus /></Field>
      {birdieOn && <button type="button" onClick={ask} className={LINK + ' self-start'}>{v.trim() ? 'Ask the assistant to improve it' : 'Ask the assistant to write it'}</button>}
    </EditPopup>
  );
}

function SelectPopup({ ctx, field, title, hint, options, onClose }: { ctx: Ctx; field: string; title: string; hint?: string; options: [string, string][]; onClose: () => void }) {
  const [v, setV] = useState(s(ctx.form[field]) || options[0][0]);
  return (
    <EditPopup title={title} hint={hint} onClose={onClose} onSave={() => ctx.save({ [field]: v })}>
      <Field label={title}><select value={v} onChange={e => setV(e.target.value)} className={FIELD} autoFocus>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
    </EditPopup>
  );
}

/** AMENITIES-2: what a golfer deciding where to play needs, grouped, each a yes/no or a short pick, in one column of
 *  rows. Walking and riding carts are shown from Schedule, not asked. With a range, the bucket list sits right under it
 *  ("Range buckets you sell"); a range with a bucket on sale sells its balls, so Course.rangeBallsFree follows the
 *  list (the same fact the old "Do you sell range balls?" Yes/No set). */
function AmenitiesPopup({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [a, setA] = useState<Amenities>(() => amenitiesFrom(ctx.form as FacilityFields));
  // An older course's lines read together can be longer than a new line may be: it keeps every word it had.
  const [otherMax] = useState(() => Math.max(OTHER_MAX, a.other.length));
  const [buckets, setBuckets] = useState<RangeBucket[] | null>(null);
  const firstList = useRef(true);
  const around = (ctx.form.gettingAround as GettingAround) ?? null;
  const set = <K extends keyof Amenities>(k: K, v: Amenities[K]) => setA(x => ({ ...x, [k]: v }));
  const ballsFree = (list: RangeBucket[]) => !list.some(b => b.active);
  // A bucket added or stopped saves itself; the range-balls flag follows straight away (not only on Save), so a
  // bucket on sale is never rung up at $0 at checkout because the popup was closed with Cancel.
  async function onBuckets(list: RangeBucket[]) {
    setBuckets(list);
    if (firstList.current) { firstList.current = false; return; }
    const free = ballsFree(list);
    if (free !== (ctx.form.rangeBallsFree !== false)) await ctx.save({ rangeBallsFree: free });
  }
  const ranges = RANGE_CHOICES.concat(a.range === 'toptracer' ? [{ key: 'toptracer', label: 'Toptracer bays' }] : a.range === 'yes' ? [{ key: 'yes', label: 'Yes, surface not set' }] : []);
  const line = (id: string, label: string, control: ReactNode, note?: string) => (
    <div className="flex items-center justify-between gap-4 min-h-[44px] py-1">
      <span className="min-w-0"><span id={id} className="block text-[14px] text-ink">{label}</span>{note && <small className="block text-[12.5px] text-ink-soft">{note}</small>}</span>
      {control}
    </div>
  );
  // Named by the row's own label (aria-labelledby), so a phone keeps the 40×24 switch (SetupSwitch says why).
  const yesNo = (k: YesNoKey, label: string) => line(`am-${k}`, label, <SetupSwitch on={a[k]} onChange={v => set(k, v)} labelledBy={`am-${k}`} />);
  return (
    <EditPopup title="Amenities" size="lg" hint="Listed on your booking page so golfers know what to expect."
      onClose={onClose} onSave={() => ctx.save({ ...amenityPatch(a), ...(a.range !== 'none' && buckets ? { rangeBallsFree: ballsFree(buckets) } : {}) })}>
      <div className="flex flex-col gap-4">
        {AMENITY_GROUPS.map(g => (
          <fieldset key={g.title} className="flex flex-col">
            <legend className="w-full pb-1 mb-1 border-b border-line text-[13px] font-semibold text-ink-soft">{g.title}</legend>
            {g.title === 'Getting around' && <>
              {line('am-walk', 'Walking', <span className="text-[13.5px] font-medium text-ink">{around ? WALKING_WORDS[around.walking] : <Muted>Not set yet</Muted>}</span>, 'From your prices on Schedule.')}
              {line('am-carts', 'Riding carts', <span className="text-[13.5px] font-medium text-ink">{around ? (around.carts ? 'Yes' : 'No') : <Muted>Not set yet</Muted>}</span>, 'From your prices on Schedule.')}
            </>}
            {g.items.map(it => it.key === 'range'
              ? <div key="range">
                  {line('am-range', it.label, (
                    <select value={a.range} onChange={e => set('range', e.target.value as RangeKind)} aria-labelledby="am-range" className={FIELD + ' !w-auto min-w-[150px]'}>
                      {ranges.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
                    </select>
                  ))}
                  {a.range !== 'none' && <div className="pb-2"><RangeBuckets onChange={onBuckets} /></div>}
                </div>
              : <div key={it.key}>{yesNo(it.key as YesNoKey, it.label)}</div>)}
          </fieldset>
        ))}
        <Field label="Anything else (optional)">
          <input value={a.other} onChange={e => set('other', e.target.value)} maxLength={otherMax} className={FIELD} />
        </Field>
      </div>
    </EditPopup>
  );
}

/** Onboarding v2's setup frame (/dashboard/setup) shows two pages of this area: Course basics (Name and location,
 *  Facilities) and Logo and photos (Booking Page), as the approved mockup draws them. In setup no group carries its
 *  intro note, Name and location drops the Status row, and Booking Page drops Course type, Year opened and Gift cards.
 *  Every row and popup is this area's own. */
export type CourseSetupPage = 'basics' | 'look';

export function CourseArea({ ctx, setup }: { ctx: Ctx; setup?: CourseSetupPage }) {
  const f = ctx.form;
  const show = (g: 'identity' | 'page' | 'facilities') => !setup || (setup === 'look' ? g === 'page' : g !== 'page');
  const [pop, setPop] = useState<Pop>('');
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [tees, setTees] = useState<{ name: string; yardage?: number | null }[] | null>(null);
  const close = () => setPop('');
  const edit = ctx.canEdit ? (p: Pop) => () => setPop(p) : () => undefined;
  const ownerEdit = ctx.owner ? (p: Pop) => () => setPop(p) : () => undefined;
  const lookOpen = (p: LookPop) => (ctx.canEdit ? () => setPop(p) : undefined);

  useEffect(() => {
    dfetch<Photo[]>('/api/operator/photos').then(r => { if (r.ok && Array.isArray(r.data)) setPhotos(r.data); else if (!r.ok) toast('Could not load your photos — reload to try again.'); });
  }, []);
  // Re-read the tees when the layout popup closes, so the row says what was just added.
  useEffect(() => {
    if (pop === 'layout') return;
    dfetch<{ name: string; yardage?: number | null }[]>('/api/operator/tee-sets').then(r => { if (r.ok && Array.isArray(r.data)) setTees(r.data); });
  }, [pop]);

  const address = [s(f.address), [s(f.city), [s(f.state), s(f.zipCode)].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  const tz = US_TIMEZONES.find(z => z.id === (s(f.timezone) || 'America/New_York'));
  const facilities = facilityPreview(f);
  const dress = ((f.dresscode as string[]) || []).map(l => l.trim()).filter(Boolean);
  const types: [string, string][] = (s(f.type) && !['public', 'private'].includes(s(f.type)) ? ['public', 'private', s(f.type)] : ['public', 'private']).map(t => [t, t.charAt(0).toUpperCase() + t.slice(1)]);
  const notSet = <Muted>Not set</Muted>;
  const ownerNote = (n: string) => (ctx.owner ? n : `${n} Only the course owner can change this.`);

  return (
    <>
      {show('identity') && <Group id="identity" title="Name and location">
        <Row id="identity-name" label="Name" note={ownerNote('On your booking page, receipts and every email.')} value={s(f.name) || notSet} onOpen={ownerEdit('name')} />
        <Row id="identity-address" label="Address" note={ownerNote('Used for directions and to find courses near a golfer.')} value={address || notSet} onOpen={ownerEdit('address')} />
        {!setup && <Row id="identity-status" label="Status" note="GreenReserve puts your page live once it's approved and payments are connected." value={s(f.liveStatus) === 'live' ? 'Live to golfers' : 'Not live yet'} />}
        <Row id="identity-tz" label="Time zone" note={ownerNote('Every tee time, report and email uses this clock.')} value={tz ? tz.label : s(f.timezone)} onOpen={ownerEdit('tz')} />
        <Row id="identity-phone" setup="phone" label="Phone" note="Shown to golfers who need to call you." value={s(f.phone) || notSet} onOpen={edit('phone')} />
      </Group>}

      {show('page') && setup === 'look' && <BookingPageSetup ctx={ctx} photos={photos} open={lookOpen} defaultColour={DEFAULT_COLOUR} />}
      {show('page') && setup !== 'look' && <Group id="page" title="Booking Page">
        <Row id="page-look" setup="logo" label="Logo and colour" note="Receipts, emails, your dashboard; your booking page until its look is set."
          value={<span className="inline-flex items-center gap-2">
            {f.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={s(f.logoUrl)} alt="" className="w-6 h-6 rounded-[7px] object-cover" /> : <Muted>No logo</Muted>}
            <i aria-hidden="true" className="w-4 h-4 rounded-full border border-line" style={{ background: s(f.brandColor) || DEFAULT_COLOUR }} />
            <span className="font-mono text-[12.5px]">{s(f.brandColor) || DEFAULT_COLOUR}</span></span>}
          onOpen={edit('look')} />
        <BookingLookRow form={f} onOpen={edit('bookLook')} />
        <Row id="page-hero" setup="hero" label="Banner photo" note={PAGE_HELP.hero} value={f.heroImageUrl ? 'Added' : notSet} onOpen={edit('hero')} />
        <Row id="page-photos" setup="gallery" label="Photos" note={PAGE_HELP.photos} value={photos ? plural(photos.length, 'photo') : '…'} onOpen={edit('photos')} />
        <Row id="page-desc" setup="description" label="Description" note={PAGE_HELP.desc} value={s(f.description).trim() ? <span className="line-clamp-2 font-normal">{s(f.description)}</span> : notSet} onOpen={edit('desc')} />
        {!setup && <Row id="page-type" label="Course type" note={ownerNote('Shown under your name. Private turns off online booking.')} value={types.find(t => t[0] === (s(f.type) || 'public'))?.[1] ?? s(f.type)} onOpen={ownerEdit('type')} />}
        {!setup && <Row id="page-year" label="Year opened" note="Optional; shown under your name." value={s(f.establishedYear) || notSet} onOpen={edit('year')} />}
        <Row id="page-web" label="Website" note={PAGE_HELP.web} value={s(f.website) || notSet} onOpen={edit('web')} />
        {!setup && <Row id="page-gift" label="Gift cards" note="Adds a Gift cards link to your booking page." value={s(f.giftCardUrl) || notSet} onOpen={edit('gift')} />}
        <Row id="page-dress" label="Dress code" note={PAGE_HELP.dress} value={dress.length ? dress.join(', ') : <Muted>None</Muted>} onOpen={edit('dress')} />
      </Group>}

      {show('facilities') && <Group id="facilities" title="Facilities">
        <Row id="fac-nines" setup="holes" label="Holes and nines" note={ownerNote('Decides which rounds you can sell on Schedule and where groups start.')}
          value={f.holes ? `${f.holes} holes${f.par ? ` · par ${f.par}` : ''}` : notSet} onOpen={() => setPop('layout')} />
        <Row id="fac-tees" setup="teesets" label="Tees" note="Listed on your booking page with yardage, rating and slope."
          value={tees === null ? '…' : tees.length ? tees.map(t => t.yardage ? `${t.name} ${t.yardage.toLocaleString('en-US')}` : t.name).join(' · ') : notSet} onOpen={() => setPop('layout')} />
        <Row id="fac-amen" label="Amenities" note="Listed on your booking page so golfers know what to expect." value={facilities.length ? facilities.join(' · ') : <Muted>None yet</Muted>} onOpen={edit('amen')} />
      </Group>}

      {pop === 'name' && <TextEdit ctx={ctx} field="name" title="Name" maxLength={120} hint="On your booking page, receipts and every email." onClose={close} />}
      {pop === 'address' && <AddressPopup ctx={ctx} onClose={close} />}
      {pop === 'tz' && <SelectPopup ctx={ctx} field="timezone" title="Time zone" hint="Your tee sheet's today, and the check-in and cancellation clocks, all run on this." options={US_TIMEZONES.map(z => [z.id, `${z.label} — ${z.id}`])} onClose={close} />}
      {pop === 'phone' && <TextEdit ctx={ctx} field="phone" title="Phone" type="tel" onClose={close} />}
      {pop === 'look' && <LookPopup ctx={ctx} onClose={close} />}
      {(pop === 'logo' || pop === 'colour') && <LookPopup ctx={ctx} part={pop} onClose={close} />}
      {pop === 'bookLook' && <BookingLookPopup ctx={ctx} onClose={close} />}
      {pop === 'hero' && (
        <EditPopup title="Banner photo" onClose={close}>
          <ImageUpload label="Your course photo" kind="hero" value={s(f.heroImageUrl)} onUploaded={url => ctx.merge({ heroImageUrl: url })} hint={`${PAGE_HELP.hero} Max 8MB. Saves on upload.`} />
        </EditPopup>
      )}
      {pop === 'photos' && <PhotosPopup photos={photos ?? []} setPhotos={fn => setPhotos(p => fn(p ?? []))} onClose={close} />}
      {pop === 'desc' && <DescriptionPopup ctx={ctx} facilities={facilities} onClose={close} />}
      {pop === 'type' && <SelectPopup ctx={ctx} field="type" title="Course type" hint="Private turns off online booking." options={types} onClose={close} />}
      {pop === 'year' && <TextEdit ctx={ctx} field="establishedYear" title="Year opened" type="number" onClose={close} />}
      {pop === 'web' && <TextEdit ctx={ctx} field="website" title="Website" type="url" onClose={close} />}
      {pop === 'gift' && <TextEdit ctx={ctx} field="giftCardUrl" title="Gift cards" type="url" hint="The page where golfers buy your gift cards." onClose={close} />}
      {pop === 'dress' && <TextEdit ctx={ctx} field="dresscode" title="Dress code" lines={4} hint="One rule per line. Leave it empty if you don't have one." toValue={v => v.split('\n').map(l => l.trim()).filter(Boolean)} onClose={close} />}
      {pop === 'layout' && (
        <EditPopup title="Holes, nines and tees" size="xl" onClose={close} hint="Each step saves itself.">
          <CourseLayoutTab holes={typeof f.holes === 'number' ? f.holes : null} par={typeof f.par === 'number' ? f.par : null} readOnly={!ctx.owner} onCourseSaved={p => ctx.merge(p)} />
        </EditPopup>
      )}
      {pop === 'amen' && <AmenitiesPopup ctx={ctx} onClose={close} />}
    </>
  );
}

