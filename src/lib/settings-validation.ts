// SD-1. Server-side validation for the operator settings PATCH. Before this the
// route copied every allow-listed key straight from the body into the row —
// `holes: -3`, `maxPlayers: 0`, `cancellationHours: 99999`, a 40KB description
// or a `javascript:` gift-card URL all saved fine. The dashboard form checks
// some of it; the API is the boundary, and staff logins could reach it raw.
//
// Every rule here is intentionally generous — it rejects nonsense, not edge
// cases a real course might have. Money fields are not handled here: they go
// through course-wire's cents conversion, which already coerces.
import { starterColumns } from './starter-sheet';

export type SettingsValidation =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

/** AUDIT-1: the longest cancellation window anywhere — the crons only read tee dates this far ahead (lib/cron-windows). */
export const CANCELLATION_HOURS_MAX = 24 * 14;

const INT_RANGES: Record<string, [number, number]> = {
  holes: [1, 45],
  par: [20, 120],
  yardage: [0, 12000],
  slope: [0, 155],
  minPlayers: [1, 8],
  maxPlayers: [1, 8],
  cancellationHours: [0, CANCELLATION_HOURS_MAX],
  checkInWindowHours: [0, 48],
  publicAdvanceDays: [1, 365],
  memberAdvanceDays: [1, 365],
  memberGraceDays: [0, 365],
  // Golfer record: the window the online-booking rule counts over.
  onlineBlockMonths: [1, 36],
  establishedYear: [1700, new Date().getFullYear()],
};
const FLOAT_RANGES: Record<string, [number, number]> = {
  courseRating: [0, 90],
};
const STRING_MAX: Record<string, number> = {
  name: 120, phone: 40, proShopPhone: 40, website: 300, giftCardUrl: 500,
  address: 200, city: 100, state: 40, zipCode: 20,
  description: 5000, walkingNote: 500, rainCheckPolicy: 1000, confirmationNote: 400,
  // Settings data (Cam 2026-11-17): the confirmation email parts (lib/confirmation-parts CONFIRMATION_PART_MAX).
  confirmationArrival: 400, confirmationParking: 400, confirmationContact: 400,
  residentCounty: 100, residentState: 40, drivingRangeType: 60, restaurantType: 60,
  tournamentFrequency: 60, caddieType: 60, caddieNote: 500,
};
const URL_FIELDS = new Set(['website', 'giftCardUrl']);
const ENUMS: Record<string, string[]> = {
  type: ['public', 'private', 'semi-private', 'municipal', 'resort'],
  walkingAllowed: ['always', 'weekdays', 'after12', 'never'],
  // SD-3: the course's clock — one of the US zones the settings page offers.
  // SP-B: the cancellation & card policy (lib/cancel-policy).
  lateFeeBasis: ['booking', 'player'],
  // Cam 2026-10-29: member rates at the counter — the member shows their membership, or any membership.
  counterMemberRate: ['member', 'any'],
  noShowFeeBasis: ['booking', 'player'],
  cartPricing: ['per_player', 'per_cart'],
  // CART-4: cart numbers and the cart ticket (lib/starter-sheet).
  cartNumbers: ['off', 'checkin', 'required', 'starter'],
  cartTicket: ['off', 'printed', 'receipt', 'both'],
  lateFeeTiming: ['hold_at_cutoff', 'late_cancel', 'late_cancel_or_no_show'],
  timezone: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'],
};
const BOOLEANS = new Set([
  'hasMemberPricing', 'hasResidentPricing', 'residentProofRequired', 'cartRequired',
  'hasDrivingRange', 'rangeBallsFree', 'sellRangeOnline', 'hasPuttingGreen', 'hasShortGameArea', 'hasProShop', 'takesCash', 'teeTimeAlertsOn',
  'hasCartGirl', 'hasLessons', 'hasClubRental', 'hasPushCartRental', 'hasBagStorage',
  'hasLockerRoom', 'hasGpsCarts', 'hasTournaments', 'hasCaddies',
  // AMENITIES-2 (Cam 2026-12-07): food and drink as three yes/no answers (lib/facilities).
  'hasRestaurant', 'hasBar', 'hasSnackBar',
]);
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** A URL a golfer may be sent to: http(s) only, or blank. Bare domains get https://. */
export function normalizeHttpUrl(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    // A host has to look like one — the URL parser is lenient about junk.
    if (!/^[a-z0-9.-]+$/i.test(u.hostname) || !u.hostname.includes('.')) return null;
    return u.toString();
  } catch { return null; }
}

export function validateSettingsPatch(body: Record<string, unknown>, allowed: string[]): SettingsValidation {
  const data: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!(key in body)) continue;
    const v = body[key];

    // GOLFER-LOGIN-1 2b (Build 2026-11-19): how far ahead a logged-in resident books. Blank = the public window.
    if (key === 'residentAdvanceDays') {
      if (v === null || v === '') { data[key] = null; continue; }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 365) return { ok: false, error: 'The resident booking window must be 1 to 365 days, or blank for the public window.' };
      data[key] = n; continue;
    }
    if (key in INT_RANGES) {
      if (v === null || v === '') { if (key === 'establishedYear') { data[key] = null; continue; } return { ok: false, error: `${key} is required.` }; }
      const n = Number(v);
      const [lo, hi] = INT_RANGES[key];
      if (!Number.isInteger(n) || n < lo || n > hi) return { ok: false, error: `${key} must be a whole number between ${lo} and ${hi}.` };
      data[key] = n; continue;
    }
    if (key in FLOAT_RANGES) {
      const n = Number(v);
      const [lo, hi] = FLOAT_RANGES[key];
      if (!Number.isFinite(n) || n < lo || n > hi) return { ok: false, error: `${key} must be a number between ${lo} and ${hi}.` };
      data[key] = n; continue;
    }
    // SP-B: automatic no-show — off (null / blank / 0) or minutes after the tee time.
    // Golfer record (Cam 2026-10-29): after this many no-shows / late cancels a golfer can't book online. Blank or 0 = off.
    if (key === 'onlineBlockNoShows' || key === 'onlineBlockLateCancels') {
      if (v === null || v === '' || v === 0 || v === '0') { data[key] = null; continue; }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 20) return { ok: false, error: 'The online-booking rule counts 1 to 20 — or leave it off.' };
      data[key] = n; continue;
    }
    if (key === 'autoNoShowMinutes') {
      if (v === null || v === '' || v === 0 || v === '0') { data[key] = null; continue; }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 10 || n > 600) return { ok: false, error: 'Automatic no-show must be between 10 and 600 minutes after the tee time.' };
      data[key] = n; continue;
    }
    if (BOOLEANS.has(key)) { data[key] = v === true || v === 'true'; continue; }
    // HOTFIX after the SD review: amenities is a String[] column. The first
    // cut listed it under STRING_MAX, whose branch refuses arrays — and the
    // Settings page sends the whole course row, so EVERY save returned 400.
    // SD-8 review: `dresscode` is the same String[] shape and was missed by
    // that hotfix — it sat in STRING_MAX, so every Booking rules save 400'd.
    // CART-4: the starter's sheet columns — only keys from the catalog, in its order.
    if (key === 'starterColumns') {
      if (!Array.isArray(v)) return { ok: false, error: 'starterColumns must be a list.' };
      data[key] = starterColumns(v.map(String)); continue;
    }
    if (key === 'amenities' || key === 'dresscode') {
      if (!Array.isArray(v)) return { ok: false, error: `${key} must be a list.` };
      data[key] = v.map(x => String(x).trim().slice(0, 120)).filter(Boolean).slice(0, 50);
      continue;
    }
    if (key in ENUMS) {
      const s = String(v ?? '');
      if (!ENUMS[key].includes(s)) return { ok: false, error: `${key} must be one of: ${ENUMS[key].join(', ')}.` };
      data[key] = s; continue;
    }
    if (key === 'brandColor') {
      const s = String(v ?? '').trim();
      if (!HEX_COLOR.test(s)) return { ok: false, error: 'brandColor must be a six-digit hex colour like #173B2A.' };
      data[key] = s; continue;
    }
    if (URL_FIELDS.has(key)) {
      const u = normalizeHttpUrl(v);
      if (u === null) return { ok: false, error: `${key} must be a web address starting with http:// or https://.` };
      if (u.length > (STRING_MAX[key] ?? 500)) return { ok: false, error: `${key} is too long.` };
      data[key] = u; continue;
    }
    if (key in STRING_MAX) {
      if (v !== null && typeof v !== 'string' && typeof v !== 'number') return { ok: false, error: `${key} must be text.` };
      const s = String(v ?? '').trim();
      if (s.length > STRING_MAX[key]) return { ok: false, error: `${key} is too long (max ${STRING_MAX[key]} characters).` };
      data[key] = s; continue;
    }
    // Anything allow-listed but not described above passes through unchanged.
    data[key] = v;
  }

  if ('minPlayers' in data && 'maxPlayers' in data && (data.minPlayers as number) > (data.maxPlayers as number)) {
    return { ok: false, error: 'minPlayers cannot be greater than maxPlayers.' };
  }
  if ('name' in data && !(data.name as string)) return { ok: false, error: 'Course name cannot be blank.' };

  return { ok: true, data };
}
