// Imported FIRST by tests that need outreach to be off: clears the postal address before
// src/lib/contact.ts is evaluated, whatever the shell or CI has set.
process.env.OUTREACH_POSTAL_ADDRESS = '';
export {};
