// Homepage redo (Cam 2026-11-18): the feature pages, one template (src/app/features/[slug]/page.tsx).
// Feature films (Cam 2026-11-29, the approved mockups): every page opens as a film, one full screen that moves a real
// screenshot (or, for the tee sheet, a live tee sheet) through a few scenes, one per scroll gesture, ending in Book a call.
// This file is the film's data and its copy, word for word as approved: a title and line, then scenes of a heading, a
// sentence and the steps of the camera (which screenshot, which regions the spotlight rings, in screenshot pixels, and
// where the soft cursor taps). The same data renders the plain version (reduced motion, no script, search engines).
// Every picture is a real screenshot of the sample course, taken by scripts/screenshots/capture*.ts into
// public/home/shots/features/<name>.png (the film draws the WebP made from it by scripts/screenshots/film-images.mjs).
// No fee wording lives here: it is on /pricing (legal/LQ-2_FEE_COPY.md).
import type { FeatureSlug } from './features';

/** Left, top, right, bottom, in the screenshot's own pixels. */
export type Region = [number, number, number, number];
/**
 * What a phone (<= 760px wide) sees instead: tighter regions, so the picture's words come out at about 11 CSS px or more on a 390px
 * screen (a laptop picture is 2160 pixels wide; a region about 700 wide fills the phone's window), its own cursor spot and its own crop.
 */
export type FilmPhone = { regions: Region[]; cursor?: [number, number]; clip?: Region };
/**
 * One resting place of the camera: a screenshot, the regions the spotlight rings, and where the cursor taps.
 * `clip` crops the picture to that rectangle while the step is on (the rest of the screenshot is not shown at all).
 * `m` is the phone's own regions. `only: 'phone'` is a step only a phone makes (one more close-up of the same scene).
 * `duo` is a phone picture shown beside this (laptop) picture, both devices whole, with nothing ringed (BOOKING-FILM-2: "Book from any device.").
 */
export type FilmStep = { shot: string; regions: Region[]; cursor?: [number, number]; clip?: Region; m?: FilmPhone; only?: 'phone'; duo?: string };
export type FilmScene = { h: string; p: string; steps: FilmStep[]; /** The plain version's pictures when they must not be the whole screenshot (cropped stills of it). */ still?: string[] };

/** A small labelled strip below a page's film (the Pro shop page's payment types), plain text labels. */
export type FeatureStrip = { h: string; items: string[]; note?: string };

export type FeaturePage = {
  slug: FeatureSlug;
  title: string;
  line: string;
  /** The screenshot behind the title (the first scene). The tee sheet's film is a live page, so its first shot is for the plain version. */
  intro: string;
  scenes: FilmScene[];
  /** The tee sheet's last scene opens a full-screen, working demo. */
  tryIt?: boolean;
  strip?: FeatureStrip;
};

export type ShotInfo = { device: 'laptop' | 'phone'; alt: string; w: number; h: number; /** A crop of another screenshot made by scripts/screenshots/film-images.mjs, for the plain version only. */ from?: { shot: string; rect: Region } };
const L = (alt: string): ShotInfo => ({ device: 'laptop', alt, w: 2160, h: 1350 });
const P = (alt: string): ShotInfo => ({ device: 'phone', alt, w: 1170, h: 2532 });

/** Every screenshot a film or a plain page uses: its device, true size and alt text. */
export const SHOTS: Record<string, ShotInfo> = {
  'tee-sheet-1': L("The tee sheet for Saturday with the day’s numbers along the top and groups by tee time"),
  'booking-1': L("The golfer booking page on a laptop: the course’s name across the top, a calendar, and Saturday’s tee times with the price for each player"),
  'booking-2': L("The booking step with the golfer’s name and email, Ride chosen and one large range bucket added"),
  'booking-3': L("The booking step’s total, what is paid now and at the course, the agree box ticked and the Book button"),
  'booking-4': P("The same booking page on a phone, with the course’s name, the calendar and Saturday’s tee times"),
  'tee-sheet-2': P("The golfer booking page listing morning tee times with prices"),
  'payments-1': P("A golfer’s phone showing the check-in page with the itemized total and a card field"),
  'payments-2': P("The booking page with range balls, the total, the course’s cancellation policy and the agree box"),
  'payments-3': L("A group opened on the tee sheet with its players, price and Check in button"),
  'payments-4': L("The Revenue page listing today’s payments"),
  'pro-shop-1': L("The pro shop register with item tiles and a sale of a large range bucket and a hot dog"),
  'pro-shop-2': L("The Stock tab listing items with how many are in stock, and one item open to add stock, its cost and a low-stock reminder"),
  'pro-shop-3': L("The Close out tab counting the register in bills and coins, with what should be in it left blank until the count is saved"),
  'pro-shop-5': L("The register’s full-screen checkout, step 1 of 2, How they pay: the sale of a large range bucket and a hot dog on the left, and on the right cash amounts and the choice of a text or email pay link"),
  'pro-shop-6': L("The register’s full-screen checkout, step 2 of 2, Take payment: the same sale, cash chosen, the amount given, the change and button to take the cash"),
  'pro-shop-4': P("The booking page with the golfer’s details, cart choice and range buckets"),
  'memberships-1': L("The Memberships page with Full Member, Senior and Junior, the residents list and member pricing"),
  'memberships-2': L("The Full Member page listing members with their dues status"),
  'memberships-3': P("The Log in page on the course’s booking page, with a member’s email entered and the 6-digit code typed in"),
  'memberships-4': P("The booking page logged in as a Senior member, showing how far ahead members can book"),
  'memberships-new-1': L("Step 1 of a new membership: its name, colour and notes for staff"),
  'memberships-new-4': L("Step 4 of a new membership: how far ahead members book and their green fee and cart rates"),
  'events-1': L("The Events page listing a league, a tournament and an outing with players and money owed"),
  'events-2': L("A tournament page with registration, money collected and its checklist"),
  'events-3': P("The event sign-up page with the entry price, what’s included and the sign-up form"),
  'events-new-1': L("Step 1 of setting up an event: choosing an outing and naming it"),
  'events-new-2': L("Step 2 of setting up an event: a shotgun start, the date and the tee sheet it holds"),
  'events-new-4': L("The event review with its details and the checklist it starts with"),
  'analytics-1': L("Analytics showing unsold spots, busiest and quietest hours and projections for the next 30 days"),
  'analytics-2': L("The monthly review for October"),
  'analytics-3': L("The assistant answering who is still to check in and drafting a pay link to confirm"),
  'analytics-bookings': L("The Bookings tab: how far ahead golfers book, group size, and online, phone or walk-in"),
  'team-1': L("The Team page with the owner, a manager, front desk and a starter"),
  'team-2': L("The Roles tab listing what each role can do"),
  'team-3': L("A staff member’s permissions by area, with areas that move money marked"),
  // Crops of a screenshot (the plain version shows these, never the whole picture): see PAYMENTS_2_FEE_BAND.
  'payments-1-crop': { ...P("A golfer’s phone showing the check-in page with the total and a card field"), h: 1080, from: { shot: 'payments-1', rect: [0, 1250, 1170, 2330] } },
  'payments-2-card': { ...P("The booking page’s card box: a card to hold the spot, and the card field"), h: 585, from: { shot: 'payments-2', rect: [0, 660, 1170, 1245] } },
  'payments-2-agree': { ...P("The booking page’s agree box, ticked before a golfer books"), h: 330, from: { shot: 'payments-2', rect: [0, 1700, 1170, 2030] } },
  'pro-shop-4-total': { ...P("The booking page’s total, what is paid now and at the course, and the Book button"), h: 772, from: { shot: 'pro-shop-4', rect: [0, 1760, 1170, 2532] } },
  'booking-3-crop': { ...L("The booking step’s total, what is paid now and at the course, the agree box ticked and the Book button"), h: 570, from: { shot: 'booking-3', rect: [0, 562, 2160, 1132] } },
  'pro-shop-4-crop': { ...P("The booking page with the cart choice and range buckets"), h: 560, from: { shot: 'pro-shop-4', rect: [0, 920, 1170, 1480] } },
};

/**
 * The booking page's policy text, in payments-2's own pixels: its "$10 fee", "$25 no-show fee" and "$3.00 booking fee ($1.50 per
 * player)" lines. The film and the plain version never show this band (feature-films-test pins it): fees are on /pricing, word for word.
 */
export const PAYMENTS_2_FEE_BAND: [number, number] = [1250, 1700];
/** booking-3 (the booking step on a laptop, scrolled to its end): its "Fees" row ends above this line, in the picture's own pixels. The film and the plain version only show what is below it. */
export const BOOKING_3_FEES_END = 545;

/** The last scene of every film. Its button goes to the page's Book a call block. */
export const CALL = { h: "Book a call.", p: "Pick a time and we will walk through GreenReserve with your own times, rates and members." };

const st = (shot: string, regions: Region[], cursor?: [number, number]): FilmStep => (cursor ? { shot, regions, cursor } : { shot, regions });

export const FEATURE_PAGES: FeaturePage[] = [
  {
    slug: 'tee-sheet', title: "Tee sheet and online booking.", line: "Every booking on one sheet, and an easy way for golfers to book online.",
    intro: 'tee-sheet-1', tryIt: true,
    scenes: [
      { h: "Every booking on one sheet.", p: "Online, phone and walk-in bookings land in one place. The top line shows players booked, groups on the course, who has checked in, and what is paid.", steps: [st('tee-sheet-1', [])] },
      { h: "An easy booking experience for your golfers.", p: "Golfers pick a day, their players, holes and walking or riding, and see only the times that fit.", steps: [st('tee-sheet-2', [])] },
      { h: "Check groups in from the tee sheet.", p: "Open a group and check them in, right from the sheet.", steps: [st('payments-3', [])] },
      { h: "Know who has paid.", p: "Paid, owes and unpaid show on every group, and the numbers at the top add up as you go.", steps: [st('tee-sheet-1', [])] },
    ],
  },
  {
    // BOOKING-FILM-2 (Cam 2026-12-16): laptop pictures like the other films (the phone pictures went soft and showed as a slab), and "Book from any device."
    slug: 'booking-page', title: "Golfer booking page.", line: "Golfers pick a time, choose players and a cart, and book on your course’s own page, with no app to download.",
    intro: 'booking-1',
    scenes: [
      { h: "Your course’s own page.", p: "Golfers see your course’s name and colour, pick a day within the window you set, and see the times that fit their group with the price for each player.", steps: [
        { ...st('booking-1', [[20, 30, 2140, 160]]), m: { regions: [[20, 30, 780, 290]] } },
        { ...st('booking-1', [[52, 353, 556, 1147]]), m: { regions: [[52, 353, 556, 950]] } },
        { ...st('booking-1', [[592, 300, 2108, 1350]]), m: { regions: [[592, 300, 1210, 900]] } },
      ] },
      { h: "Players, walking or riding, and range balls.", p: "They add their details, choose to walk or ride, and add a range bucket if you offer them.", steps: [
        { ...st('booking-2', [[522, 300, 1638, 801]]), m: { regions: [[522, 300, 1260, 801]] } },
        { ...st('booking-2', [[522, 815, 1638, 1200]]), m: { regions: [[522, 815, 1260, 1200]] } },
      ] },
      { h: "See the total, then book.", p: "The total is on the screen before they book, with what is paid now and what is paid at the course. Apple Pay and Google Pay show on phones that have one set up.", steps: [
        { ...st('booking-3', [[510, 554, 1650, 1140]], [1080, 1054]), clip: [518, 562, 1642, 1132], m: { regions: [[518, 562, 1260, 1132]] } },
        { ...st('booking-3', [[900, 562, 1642, 1132]]), clip: [518, 562, 1642, 1132], only: 'phone' as const },
      ], still: ['booking-3-crop'] },
      { h: "Book from any device.", p: "The same page fits a phone or a computer, so golfers can book from wherever they are.", steps: [
        { ...st('booking-1', []), duo: 'booking-4' },
      ] },
    ],
  },
  {
    slug: 'payments', title: "Payments.", line: "Golfers pay on their phone or at the counter, and card payments go into your own Stripe account.",
    intro: 'payments-4',
    scenes: [
      { h: "Golfers check in online or at the course.", p: "They pay by card, Apple Pay or Google Pay on their phone, or with cash at the counter if your course takes it.", steps: [{ ...st('payments-1', [[128, 1262, 1042, 2290]]), clip: [0, 1250, 1170, 2330] }], still: ['payments-1-crop'] },
      { h: "Your no-show policy, agreed up front.", p: "Golfers agree to your cancellation policy before they book, and a card is saved when your policy has fees.", steps: [
        { ...st('payments-2', [[40, 700, 1130, 1225]]), clip: [0, 660, 1170, 1245] },
        { ...st('payments-2', [[40, 1715, 1130, 2010]]), clip: [0, 1700, 1170, 2030] },
      ], still: ['payments-2-card', 'payments-2-agree'] },
      { h: "Every payment, kept and organized.", p: "Take card or cash at the counter, and every payment is stored and organized by day.", steps: [
        { ...st('payments-3', [[1195, 4, 2135, 580]], [1662, 396]), m: { regions: [[1230, 250, 1940, 460]], cursor: [1662, 396] } },
        { ...st('payments-4', [[455, 185, 2115, 640]]), m: { regions: [[480, 200, 1190, 560]] } },
        { ...st('payments-4', [[1560, 200, 2120, 560]]), only: 'phone' as const },
      ] },
    ],
  },
  {
    slug: 'pro-shop', title: "Pro shop and range.", line: "Sell, stock and price everything in one place.",
    intro: 'pro-shop-1',
    strip: { h: "Ways to take payment", items: ['Card', 'Apple Pay', 'Google Pay', 'Pay link by text', 'Stripe card reader', 'Cash', 'Pay at the course', 'Member account'],
      note: "Apple Pay and Google Pay show on golfers’ phones that have one set up. Card payments go through your own Stripe account." },
    scenes: [
      { h: "Sell from one register.", p: "Tap items to build the sale and add a discount. Then press Charge.", steps: [{ ...st('pro-shop-1', [[1450, 236, 2108, 945]], [1779, 848]), m: { regions: [[1470, 330, 2108, 900]], cursor: [1779, 848] } }] },
      { h: "Range balls, sold at booking.", p: "Golfers can add a bucket when they book, if you turn it on, and the same buckets sell at the register.", steps: [{ ...st('pro-shop-4', [[50, 975, 1125, 1455]]), clip: [0, 920, 1170, 1480] }], still: ['pro-shop-4-crop'] },
      { h: "Charge opens a full-screen checkout.", p: "Press Charge and the sale fills the screen. Pick how they pay, then take the payment.", steps: [
        { ...st('pro-shop-5', [[1296, 178, 2117, 664]], [1396, 441]), m: { regions: [[1300, 178, 2064, 664]], cursor: [1396, 441] } },
        { ...st('pro-shop-6', [[1296, 275, 2117, 1123]]), m: { regions: [[1300, 275, 2064, 700]] } },
        { ...st('pro-shop-6', [[1439, 1207, 2117, 1320]], [1777, 1264]), m: { regions: [[1300, 1000, 2064, 1330]], cursor: [1777, 1264] } },
      ] },
      { h: "Manage your inventory.", p: "Set prices, enter what each item cost you, and get an email when stock runs low. Count the register at close if you want to.", steps: [
        { ...st('pro-shop-2', [[1515, 965, 2090, 1095]]), m: { regions: [[1515, 520, 2090, 1095]] } },
        { ...st('pro-shop-3', [[474, 238, 1277, 1346]]), m: { regions: [[498, 255, 1250, 800]] } },
      ] },
    ],
  },
  {
    slug: 'memberships', title: "Memberships and log-in.", line: "Your members, their dues and their perks, in one place.",
    intro: 'memberships-1',
    scenes: [
      { h: "Each membership, its own price and rules.", p: "Name it, set its price, then its rates and how far ahead its members can book.", steps: [
        { ...st('memberships-1', [[458, 400, 1558, 780]]), m: { regions: [[520, 470, 1260, 760]] } },
        { ...st('memberships-new-1', [[576, 240, 1584, 1104]]), m: { regions: [[640, 440, 1380, 760]] } },
        { ...st('memberships-new-4', [[576, 24, 1584, 1320]]), m: { regions: [[630, 220, 1370, 640]] } },
      ] },
      { h: "All your members in one place.", p: "Each member's membership, dues and details, in one list.", steps: [{ ...st('memberships-2', [[458, 458, 1558, 1346]]), m: { regions: [[480, 560, 1180, 1130]] } }] },
      { h: "Members log in with a code.", p: "No password to remember: members type their email, get a code, and they are in. They see their bookings, book further ahead and get member prices, if your course sets them.", steps: [
        { ...st('memberships-3', [[40, 130, 1130, 1060]]), m: { regions: [[40, 420, 1130, 1060]] } },
        { ...st('memberships-4', [[4, 4, 1166, 412], [30, 1600, 1140, 1960]]), m: { regions: [[4, 4, 1166, 412]] } },
        { ...st('memberships-4', [[30, 1600, 1140, 1960]]), only: 'phone' as const },
      ] },
    ],
  },
  {
    slug: 'events', title: "Events.", line: "Leagues, tournaments and outings, set up step by step, with online sign-up.",
    intro: 'events-1',
    scenes: [
      { h: "Every event on one page.", p: "Sign-ups, what is owed and what is still to do.", steps: [{ ...st('events-1', [[470, 460, 1565, 965], [1598, 435, 2105, 865]]), m: { regions: [[480, 520, 1180, 960]] } }] },
      { h: "Set up an event, step by step.", p: "Pick the tee times, set the price per player and what is included, and follow the checklist until it is ready.", steps: [
        { ...st('events-new-1', [[560, 29, 1600, 1323]]), m: { regions: [[600, 380, 1260, 900]] } },
        { ...st('events-new-2', [[560, 35, 1600, 1315]]), m: { regions: [[600, 330, 1260, 880]] } },
        { ...st('events-new-4', [[560, 240, 1600, 1345]]), m: { regions: [[600, 250, 1330, 800]] } },
      ] },
      { h: "Golfers sign up online, or you add them.", p: "Golfers sign up from the event's own page, or you enter the players an organizer sends you.", steps: [
        { ...st('events-3', [[40, 445, 1130, 1235], [40, 1285, 1130, 2200]]), m: { regions: [[40, 445, 1130, 1230]] } },
        { ...st('events-3', [[40, 1285, 1130, 2200]]), only: 'phone' as const },
      ] },
    ],
  },
  {
    slug: 'analytics', title: "Analytics and the AI assistant.", line: "Understand your course: what is working, what is not, and what is coming.",
    intro: 'analytics-1',
    scenes: [
      { h: "See where you are improving, and where you are not.", p: "Revenue, bookings, rounds and how full the sheet was, each against the period before.", steps: [{ ...st('analytics-2', [[455, 100, 2125, 432]]), m: { regions: [[455, 110, 1200, 430]] } }] },
      { h: "See how golfers book.", p: "How far ahead they book, how big their groups are, and whether they book online, by phone or walk in.", steps: [
        { ...st('analytics-bookings', [[440, 400, 2130, 1340]]), m: { regions: [[455, 540, 1205, 840]] } },
        { ...st('analytics-bookings', [[455, 1030, 1215, 1340]]), only: 'phone' as const },
      ] },
      { h: "See where you are headed.", p: "The next 30 days of rounds and revenue against the last 30, and which days next week are falling behind.", steps: [
        { ...st('analytics-1', [[455, 740, 2125, 1346]]), m: { regions: [[455, 760, 1110, 1000]] } },
        { ...st('analytics-1', [[455, 1030, 1060, 1346]]), only: 'phone' as const },
        { ...st('analytics-1', [[1560, 1030, 2125, 1346]]), only: 'phone' as const },
      ] },
      { h: "A written review every month.", p: "Built only from your own numbers: what went well, what fell short and what to try next.", steps: [
        { ...st('analytics-2', [[455, 560, 2125, 1346]]), m: { regions: [[455, 600, 1210, 975]] } },
        { ...st('analytics-2', [[455, 1040, 1210, 1300]]), only: 'phone' as const },
      ] },
    ],
  },
  {
    slug: 'team', title: "Team and permissions.", line: "A log-in for every person on your staff, with only the access they need.",
    intro: 'team-1',
    scenes: [
      { h: "A log-in for each person.", p: "Invite your staff and put each one in a role.", steps: [{ ...st('team-1', [[455, 235, 1925, 1240]]), m: { regions: [[455, 330, 1100, 860]] } }] },
      { h: "Manage who sees what.", p: "Set each role's access area by area, from the tee sheet to the money.", steps: [{ ...st('team-2', [[455, 335, 1925, 915]]), m: { regions: [[455, 335, 1010, 830]] } }] },
    ],
  },
];

export const featurePage = (slug: string) => FEATURE_PAGES.find(p => p.slug === slug);

/** The pictures of a scene, once each, in order (the plain version shows these; the film moves between them). */
export const sceneShots = (sc: FilmScene) => Array.from(new Set(sc.steps.flatMap(s => (s.duo ? [s.shot, s.duo] : [s.shot]))));
/** The pictures the plain version shows for a scene: its cropped stills when it has them, otherwise its screenshots. */
export const plainShots = (sc: FilmScene) => sc.still ?? sceneShots(sc);
/** Every picture a film draws: the first scene's, then each scene's. */
export const filmShots = (p: FeaturePage) => Array.from(new Set([p.intro, ...p.scenes.flatMap(sceneShots)]));
