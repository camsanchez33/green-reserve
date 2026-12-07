# Email 1 — first touch

**To:** the course's published business contact (pro shop, manager, or the parks/recreation office for
a town or county course). **From:** Cam, admin@greenreserve.app. No tracking pixels and no attachments.
The only image is the small wordmark in Cam's signature (Cam 2026-12-07).

Fill the `{…}` from the list. If you can't fill `{one true thing}` with something real you saw on their
website, leave the sentence out — a fake personal line is worse than none.

---

**Subject:** Free online booking and tee sheet for {Course short name}

**Format (Cam 2026-12-07):** the whole email is in a serif font (Times New Roman; Gmail's "Serif"), the two links are
bold, and every outreach email ends with Cam's signature below, word for word, including the GreenReserve wordmark.

Good morning,

My name is Cam Sanchez; I am a sophomore in college, and over the past year i have been building GreenReserve. We offer golf courses with a free online booking software, no setup fee, no monthly fee and no commission.

I noticed that your course takes tee times by phone. With GreenReserve you can:

- Run your course in one place: A tee sheet and POS system to manage tee times, store sales, and payments.
- Let golfers book anytime: A branded online booking page where golfers can reserve tee times 24/7.
- See what’s working: An analytics dashboard to track performance, spot trends, and identify opportunities to improve your business.

Learn more about what we provide: **[greenreserve.app](https://greenreserve.app)**

If you are interested, book a call and demo here: **[greenreserve.app/demo](https://greenreserve.app/demo)**

Feel free to respond to this email with any questions.

--

Best,

**Cam Sanchez**
Founder | **GreenReserve LLC**
admin@greenreserve.app
{Postal address — the OUTREACH_POSTAL_ADDRESS setting; never written in this repo}
[GreenReserve wordmark, 191 × 22]

Cam's text, word for word (Cam 2026-12-07: "keep it the way i had it"). The "I noticed…" line must be true for that
course (from their website or a call); if it isn't, write a true one or leave the sentence out.

### HTML for Gmail drafts (use exactly this shape)

```html
<div dir="ltr"><font face="times new roman, serif">Good morning,<br><br>My name is Cam Sanchez; I am a sophomore in college, and over the past year i have been building GreenReserve. We offer golf courses with a free online booking software, no setup fee, no monthly fee and no commission.<br><br>I noticed that your course takes tee times by phone. With GreenReserve you can:<br><ul><li>Run your course in one place: A tee sheet and POS system to manage tee times, store sales, and payments.</li><li>Let golfers book anytime: A branded online booking page where golfers can reserve tee times 24/7.</li><li>See what’s working: An analytics dashboard to track performance, spot trends, and identify opportunities to improve your business.</li></ul>Learn more about what we provide: <a href="https://greenreserve.app"><b>greenreserve.app</b></a><br><br>If you are interested, book a call and demo here: <a href="https://greenreserve.app/demo"><b>greenreserve.app/demo</b></a><br><br>Feel free to respond to this email with any questions.<br></font><br>
<font face="garamond, times new roman, serif">-- <br><br>Best,<br><br><b>Cam Sanchez</b><br>Founder | <b>GreenReserve LLC</b><br><a href="mailto:admin@greenreserve.app">admin@greenreserve.app</a><br>{postal address}<br><br></font>
<img src="https://greenreserve.app/brand/email-wordmark-3x.png" alt="GreenReserve" width="191" height="22"></div>
```

Drafts made through the Gmail API don't get Gmail's own signature added, so the signature above is always
written into the draft itself. The wordmark is our hosted image (`public/brand/email-wordmark-3x.png`).

---

## Why it's written this way

- **The ask is one line with a choice.** The task asks for one ask; "pick a time, or reply" is one ask
  with two doors, because a GM who isn't ready for a demo will still answer a question.
- **The fee is in the first email.** "Free" without the $1.50 reads like a trick, and "how do you make
  money" is the first thing they'd ask. Both sentences are LQ-2's, word for word.
- **No feature list.** Three things a counter cares about. The rest is for the demo.
- **"A few courses … first" is true** (there are no live courses yet) and it is the reason to answer now.
  Don't claim other courses are using it until one is.
