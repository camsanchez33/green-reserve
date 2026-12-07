// READER-1 (Cam 2026-12-07: "The reader is a big part of set up so it needs to be there"): the three switches of
// the card reader step, in one file so pages, routes and tests read them without importing anything else. Pure.
//
//   READER_SALES_ON   the whole purchase path: the "Your card reader" page of setup, its pay button, the
//                     Checkout Session on GreenReserve's own Stripe account, and admin's "Readers to order".
//                     OFF until Cam's accountant has answered on sales tax for reselling hardware. While it is
//                     off the page does not exist, the routes answer 404 and nothing can be charged.
//   READER_REQUIRED   Go live's Blocking row "Card reader set up" (lib/setup-steps) and the same check in
//                     goLive() / askToGoLive() (lib/course-golive). OFF until Cam turns it on with
//                     READER_SALES_ON. A test course (Course.isTest) is never held by it.
//   READER_TAX_ON     Stripe Tax on the Checkout Session (automatic_tax). OFF: no tax line at all.
//
// Turning one on is its one line here. Production code never assigns `readerSwitch`; a test sets its
// functions to try a switch without flipping the constant (as lib/onboarding-switch setupV2Switch).
export const READER_SALES_ON = false;
export const READER_REQUIRED = false;
export const READER_TAX_ON = false;

export const readerSwitch: { salesOn: () => boolean; required: () => boolean; taxOn: () => boolean } = {
  salesOn: () => READER_SALES_ON,
  required: () => READER_REQUIRED,
  taxOn: () => READER_TAX_ON,
};
