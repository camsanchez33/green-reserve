# Cal.com booking questions

Cam 2026-12-05: "can we make it so the Cal.com booking asks the information needed for the call, like course name and some other general questions." Cam, same day: the booking does NOT ask how many holes, how they take tee times today, or green fees; those stay on the brief for admin to fill in on the call.

The answers land on the course's brief on `/admin/inquiries/[id]` (the Cal.com webhook, `src/app/api/calcom/webhook/route.ts`). They only fill brief fields that are still empty: anything admin or the inquiry form already filled is never overwritten. The page's timeline says which fields came from the booking ("Filled in from the Cal.com booking: Town, State, Role"). The code's list is `CALCOM_QUESTIONS` in `src/lib/calcom-answers.ts`; this page must match it (`scripts/calcom-answers-test.ts` checks every identifier, label and option below is here).

## Set it up (once)

1. Sign in to Cal.com and open **Event Types**, then the GreenReserve call event (the one `CALCOM_BOOKING_URL` points at).
2. Open the **Advanced** tab and scroll to **Booking questions**.
3. Leave Cal.com's own Name, Email and phone questions as they are.
4. For each question below, press **Add a question**, then set **Input type**, **Identifier**, **Label**, the options (for a Select), and **Required** or **Optional**, exactly as written. Cal.com fills the Identifier in from the label as you type; replace it with the one below. Press **Save** on each question.
5. Drag them into this order if Cal.com put them elsewhere.
6. Press **Save** at the top of the event type.
7. Book a test call on the public link, then check the new inquiry's brief in admin shows the answers. Cancel the test booking in Cal.com.

If you already have a "Course name" question, edit it to match the first row rather than adding a second one.

## The questions

1. Identifier `course-name`
   - Input type: Short Text
   - Label: Course name
   - Required
   - Brief field: course name

2. Identifier `town-state`
   - Input type: Short Text
   - Label: Town and state
   - Placeholder (optional): Springfield, IL
   - Required
   - Brief fields: Town and State, filled together and only when both are empty on the brief. "Springfield, IL", "Springfield, Illinois" and "Springfield IL" become Springfield / IL. Without a comma only a capital two-letter code is read as the state ("Port Washington" stays a town). Anything else is kept whole as the town.

3. Identifier `website`
   - Input type: Short Text
   - Label: Course website
   - Optional
   - Brief field: Website. Kept only when it is a real web address (cleaned the same way as the course facts form).

4. Identifier `role`
   - Input type: Select
   - Label: Your role at the course
   - Options, in this order: Owner / General manager / Head pro / Something else
   - Required
   - Brief field: the contact's role ("Something else" shows as Other), only when the person booking is the inquiry's own contact (same email). On a course in outreach it goes on the contact who booked, when that contact has no role yet.

5. Identifier `anything-else`
   - Input type: Long Text
   - Label: Anything you want us to know before the call?
   - Optional
   - Brief field: "They wrote", as plain text, up to 1,000 characters, when it is empty. If the course already wrote something on the inquiry form, "They wrote" is left as it is and this goes on the page's notes list, by "From the Cal.com booking".

## Good to know

- Identifiers are matched ignoring case, hyphens and underscores, so `course_name` works too, but use the ones above.
- A question with any other identifier is ignored. Holes, how they take tee times and green fees are never read from Cal.com, even if a question for them is added.
- Changing a label in Cal.com is fine; changing an identifier stops that answer from reaching the brief.
- All answers are stored as plain text, trimmed and length-capped.
