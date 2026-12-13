// READER-1 (Cam 2026-12-07: "The reader is a big part of set up so it needs to be there") and READER-LEND
// (Cam 2026-12-08: GreenReserve lends every course its reader free): the two switches of the card reader step, in
// one file so pages, routes and tests read them without importing anything else. Pure.
//
//   READER_LEND_ON    the request path: the "Your card reader" page of setup (pick a reader, confirm where to send
//                     it, "Request my reader"; nothing is paid) and admin's "Readers to order". While it is off the
//                     page does not exist and the routes answer 404. (READER-1 called this READER_SALES_ON.)
//   READER_REQUIRED   Go live's Blocking row "Card reader set up" (lib/setup-steps) and the same check in
//                     goLive() / askToGoLive() (lib/course-golive), for EVERY course, including one set up the old
//                     way (no CourseSetup row). OFF until Cam turns it on with READER_LEND_ON and counter mode. A
//                     test course (Course.isTest) is never held by it.
//
// READER-1's third switch, READER_TAX_ON (sales tax on the sale), is gone with the sale: a loan is not a sale.
//
// Turning one on is its one line here. Production code never assigns `readerSwitch`; a test sets its
// functions to try a switch without flipping the constant (as lib/onboarding-switch setupV2Switch).
export const READER_LEND_ON = false;
export const READER_REQUIRED = false;

export const readerSwitch: { lendOn: () => boolean; required: () => boolean } = {
  lendOn: () => READER_LEND_ON,
  required: () => READER_REQUIRED,
};
