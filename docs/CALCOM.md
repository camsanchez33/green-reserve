# Cal.com booking questions

Cam 2026-12-05: "can we make it so the Cal.com booking asks the information needed for the call, like course name and some other general questions." Cam, same day: the booking does NOT ask how many holes, how they take tee times today, or green fees; those stay on the brief for admin to fill in on the call.

Cam 2026-12-07: the form is, in order, first name and last name as separate boxes; email; phone number; location as two separate boxes, city and state; website (optional); position at the course; additional notes (optional). The course name stays as well (Build's call: the brief needs it), after the phone number.

The answers land on the course's brief on `/admin/inquiries/[id]` (the Cal.com webhook, `src/app/api/calcom/webhook/route.ts`). They only fill brief fields that are still empty: anything admin or the inquiry form already filled is never overwritten. The page's timeline says which fields came from the booking ("Filled in from the Cal.com booking: Town, State, Role"). The code's list is `CALCOM_QUESTIONS` in `src/lib/calcom-answers.ts`; this page must match it (`scripts/calcom-answers-test.ts` checks every identifier, label and option below is here).

## The form, top to bottom

1. First name (Cal.com's own Name field, split)
2. Last name (same field)
3. Email (Cal.com's own)
4. Phone number (Cal.com's own)
5. Course name (`course-name`)
6. City (`city`)
7. State (`state`)
8. Website (`website`), optional
9. Position at the course (`role`)
10. Additional notes (Cal.com's own, `notes`), optional

## Set it up (once)

1. Sign in to Cal.com and open **Event Types**, then the GreenReserve call event (the one `CALCOM_BOOKING_URL` points at).
2. Open the **Advanced** tab and scroll to **Booking questions**.
3. **Name → first and last.** Press the edit (pencil) button on the **Name** question. Change it from one full-name box to first and last name (Cal.com words the switch "Split Full name into First name and Last name"). Set **First name** and **Last name** both to Required, then **Save**. Do not add your own first-name or last-name questions; the webhook reads Cal.com's own Name field.
4. **Email.** Leave Cal.com's own Email question as it is (required).
5. **Phone number.** Cal.com has its own **Phone number** question in this list (identifier `attendeePhoneNumber`), usually switched off. Switch it on, press edit, set the label to "Phone number" and Required, then **Save**. If your Cal.com does not show that question, add one: Input type Phone, Identifier `phone`, Label "Phone number", Required.
6. **Additional notes.** Cal.com has its own **Additional notes** question in this list (identifier `notes`). Keep it, switched on and Optional; that is the form's one notes box. If the form also has the custom notes question added earlier (identifier `anything-else`, "Anything you want us to know before the call?"), delete it or switch it off, so the course does not see two notes boxes. Do not add a notes question of your own.
7. **Old location box.** If the form has the old "Town and state" question (identifier `town-state`), delete it or switch it off, after adding City and State below. Bookings already made with it are still read.
8. For each question under "The questions" below, press **Add a question**, then set **Input type**, **Identifier**, **Label**, the options (for a Select), and **Required** or **Optional**, exactly as written. Cal.com fills the Identifier in from the label as you type; replace it with the one below. Press **Save** on each question. A question that already exists with that identifier (Course name, Website, the role question): edit it to match rather than adding a second one, and keep its identifier.
9. Drag the questions into the order under "The form, top to bottom".
10. Press **Save** at the top of the event type.
11. Book a test call on the public link. Check the new inquiry in admin shows the first and last name, the phone number, and the answers on its brief (town and state as two fields, state as a two-letter code). Cancel the test booking in Cal.com.

## The questions

1. Identifier `course-name`
   - Input type: Short Text
   - Label: Course name
   - Required
   - Brief field: course name

2. Identifier `city`
   - Input type: Short Text
   - Label: City
   - Required
   - Brief field: Town. Filled together with State, and only when both are empty on the brief. If someone types "Springfield, IL" here, the town is kept as Springfield when the State box says the same state or is empty.

3. Identifier `state`
   - Input type: Short Text
   - Label: State
   - Placeholder (optional): NY
   - Required
   - Brief field: State, as the two-letter code. "NY", "ny", "N.Y." and "New York" all become NY. Anything that is not a US state (a province, a typo) is kept as typed.

4. Identifier `website`
   - Input type: Short Text
   - Label: Website
   - Optional
   - Brief field: Website. Kept only when it is a real web address (cleaned the same way as the course facts form).

5. Identifier `role`
   - Input type: Select
   - Label: Position at the course
   - Options, in this order: Owner / General manager / Head pro / Something else
   - Required
   - Brief field: the contact's role ("Something else" shows as Other), only when the person booking is the inquiry's own contact (same email). On a course in outreach it goes on the contact who booked, when that contact has no role yet.

## Name, email, phone and notes (Cal.com's own fields)

- **Additional notes.** Cal.com's own question, identifier `notes`. Brief field: "They wrote", as plain text, up to 1,000 characters, when it is empty. If the course already wrote something on the inquiry form, "They wrote" is left as it is and this goes on the page's notes list, by "From the Cal.com booking".

- **Name.** With the Name question split, Cal.com sends the first and last name separately and the inquiry stores them as first name and last name. With one full-name box (the old setting) the name is split at the first space, as before. Both work.
- A new inquiry opened by a booking takes the name and phone from the booking. On an inquiry that already exists, they fill only what is empty, and only when the person booking is the inquiry's own contact (same email): the phone when there is none, and first and last name when both are empty and the name on record is empty or the same name. On a course in outreach, the contact who booked gets the phone when that contact has none.
- A phone number from a booking is a number to call. It is never treated as agreement to be texted.

## Good to know

- Identifiers are matched ignoring case, hyphens and underscores, so `course_name` works too, but use the ones above.
- A question with any other identifier is ignored. Holes, how they take tee times and green fees are never read from Cal.com, even if a question for them is added.
- Changing a label in Cal.com is fine; changing an identifier stops that answer from reaching the brief.
- The old form still works: the single "Town and state" box (`town-state`; "Springfield, IL" becomes Springfield / IL) is read when a booking has no City or State answer, the old custom notes question (`anything-else`) is read when Cal.com's own notes box is empty, and the old labels ("Course website", "Your role at the course", "Anything you want us to know before the call?") are still recognised.
- All answers are stored as plain text, trimmed and length-capped.
