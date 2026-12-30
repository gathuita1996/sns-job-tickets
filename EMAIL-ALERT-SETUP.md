# The 5:31 pm late-payment email (Updates 52 and 53) and the warning-letter email (Update 55)

Every evening, one minute after the **5:30 pm** closing hour, the server checks whether any **transport** or **expense / purchase** payment is still unpaid. If something is, the **Director gets one short email**. If everything has been paid, nothing is sent. It does this on **every day of the week, Sundays and public holidays included** (since Update 53).

You do not have to set this up to use updates 52 and 53. Until you do, no email is sent and nothing else is affected, and you can set it up on any day.

**Time needed:** about 15 minutes (plus a little more if you verify your own domain with Resend).

---

## What the email says

**Subject**

```
Late payments: KSh 4,700 unpaid after closing
```

**Message**

```
Hello Naibei,

These payments are still unpaid after the 5:30 pm closing time:

- Transport: KSh 1,200 (2 staff members)
- Expenses / purchases: KSh 3,500 (1 request)

Open Job Cards to pay: https://snsjobcard.netlify.app

Swahili Net Solution
```

The names and amounts change every time; the words do not. A line appears only for the kinds that are really owed. If someone presses **Run now** before 5:30 pm to try it out (Step 4), the subject starts with **[Test]** and the message says it is a test run, so nobody mistakes it for a real alert.

## What counts as "still unpaid"

It is the same money you see in the app, over **all** days, not only today:

- **Transport:** a job's transport amount that has not been marked paid (the "unpaid" figure on the **Transport** tab). The number in brackets is how many staff members are owed.
- **Expenses / purchases:** the rows that have a **Mark as Paid** button on the Expenses screen: a purchase whose receipt has been attached and is waiting for payment, and an approved service that has not been paid. The number in brackets is how many requests.
- **Not counted:** requests still waiting for approval, rejected ones, approved purchases that have not been bought yet (no receipt), anything already paid, and anything the Director paid in advance with **Approve and pay**.

Money that has been waiting since an earlier day is still unpaid, so it appears in every evening's email until it is marked paid. The first email after you start may therefore include older amounts that were paid in cash but never marked as paid in the app; mark them as paid once and they disappear.

## When it is sent

- At **5:31 pm Nairobi time, every day of the week**. **Sundays and public holidays are not skipped**: a technician can be called out on any day, so a payment can be late on any day. The public holidays the Director adds under **Staff → Leave → Policy & holidays** are only for counting leave; they do not stop this email.
- Netlify reads schedules in UTC, and Nairobi is three hours ahead all year, so the schedule is **14:31 UTC**. Netlify starts the function at that minute and the email then takes a few seconds to arrive. Netlify does not promise the exact second, so "5:31 pm" means the 5:31 minute, not 5:31:00.
- Only the **live (published) site** runs it on its schedule. A deploy preview or a branch deploy does not.
- The same email is never sent twice in one minute, even if Netlify or the network repeats the request.

---

## Before you start

1. **The site is deployed from GitHub** (README, Part 3, Option A). The email runs as a Netlify Function, which Netlify builds for you. A drag-and-drop of the `dist` folder has no functions.
2. **The Director is set in the app and has an email address.** Open **Staff**, click the person, press **Make Director** (only an admin can). The email goes to the address on the Director's account (the one they signed up with). To send somewhere else, or to more than one person, use `ALERT_EMAIL_TO` in Step 2.
3. **`SUPABASE_SERVICE_ROLE_KEY` is already set in Netlify** if you did Step 4 of WHATSAPP-SETUP.md. If not, add it in Step 2 below. The email uses it to read what is unpaid, because nobody is logged in when it runs.

---

## Step 1. Resend (the service that sends the email)

1. Go to **resend.com** and create a free account. Use the email address that should receive the test emails (the Director's, if you can): see the note under point 3.
2. **API Keys → Create API Key.** Name it `sns-late-payments`, give it **Sending access**, and press **Add**. Copy the key (it starts with `re_`) **now**; Resend shows it once. This is `RESEND_API_KEY`. Treat it like a password.
3. **Recommended: your own sender address.** **Domains → Add Domain**, type your domain, add the DNS records Resend shows at the place that manages your domain, and press **Verify DNS Records** (click by click just below). Then you can send from, for example, `Swahili Net Solution <letters@swahilinetsolution.co.ke>` (`ALERT_EMAIL_FROM`, Step 2).
   - Without a verified domain, Resend only lets you send from its test address and **only to the email address your Resend account was opened with** (the error says *You can only send testing emails to your own email address*). That is enough if the Director's email is the one the Resend account was opened with.

At the time of writing the free plan allows 100 emails a day and 3,000 a month. This sends at most one a day.

### Verifying the domain in Resend, click by click

A warning letter goes to the member's own address, so this is the step that makes it work (see "Update 55" below). You do it once. (Update 58 added these steps; Resend and your DNS host may word a button a little differently, but it is the same place.)

1. In Resend open **Domains** and press **Add Domain**. Type `swahilinetsolution.co.ke`. Resend itself recommends a subdomain such as `mail.swahilinetsolution.co.ke`; either works. If you verify only a subdomain, the address in `ALERT_EMAIL_FROM` must be on that subdomain. If it asks for a region, any one will do.
2. Open the domain and its **Records** tab. It lists the DNS records to add: usually TXT and MX records for SPF on `send`, and a TXT record for DKIM at `resend._domainkey`. A domain added after August 2026 may show CNAME records instead. Add whatever the tab shows, and skip a record marked for receiving mail: the app only sends.
3. Add each record where the domain's DNS is managed: log in where you bought `swahilinetsolution.co.ke` (or at your web host) and look for "DNS", "Manage DNS" or "DNS zone". Copy and paste each record exactly. In the name box paste only the first part (`send`, `resend._domainkey`), not the whole name with your domain on the end: most DNS hosts add the domain themselves, and the whole name would double it. Use the priority Resend shows for an MX record and leave the TTL as it is. (If the domain's DNS is on Vercel, Resend's **Auto Configure** button does all of this for you.)
4. Back in Resend press **Verify DNS Records**. The domain turns **Verified**, usually within 15 minutes and at most about 72 hours. If it stays pending, check every record against the **Records** tab: a doubled domain name is the usual slip, and where SPF has two records, both must be right.
5. In Netlify add `ALERT_EMAIL_FROM` with the value `Swahili Net Solution <letters@swahilinetsolution.co.ke>` (any name before the @ will do, as long as the domain is the verified one; it does not need to be a real mailbox, because a reply goes to the Director's own address), **redeploy**, then open the member's page and press **Send the email again**.

---

## Step 2. Settings in Netlify

**Netlify → your site → Project configuration → Environment variables → Add a variable.** Keep the default scopes. For the secret one, tick **Contains secret values**.

| Name | What it is | Secret |
| --- | --- | --- |
| `RESEND_API_KEY` | The key from Step 1. | yes |
| `SUPABASE_SERVICE_ROLE_KEY` | Only if it is not there yet: Supabase → Project settings → API keys → the `service_role` key (or the "secret" key that starts `sb_secret_`). It bypasses the database's security rules, so it lives **only here**. | yes |
| `ALERT_EMAIL_FROM` | Optional. The sender, for example `Swahili Net Solution <letters@swahilinetsolution.co.ke>` (an address on the domain you verified in Step 1). Without it the test sender `Swahili Net Solution <onboarding@resend.dev>` is used. | |
| `ALERT_EMAIL_TO` | Optional. One or more addresses, separated by commas, instead of the Director's address from the app. The greeting then says just "Hello,". | |
| `ALERT_APP_URL` | Optional. The address of your site, for the link at the bottom of the email, for example `https://snsjobcard.netlify.app`. Without it Netlify's own address for the site is used when it has one, otherwise the link line is left out. | |

**You do not need `SUPABASE_URL`.** The email reuses the `VITE_SUPABASE_URL` you already have.

**Then redeploy** (Deploys → Trigger deploy → Deploy site). Netlify hands new variables to functions only at deploy time.

---

## Step 3. Make sure Netlify has picked the function up

After the deploy, open **Netlify → your site → Functions** (Netlify moves its menus around from time to time; if you do not see it, look under **Logs**). You should see **late-payments-alert**, marked as scheduled. If it is not there, the site was not deployed from GitHub, or the deploy failed; read the deploy log.

---

## Step 4. Try it

1. Make sure something is unpaid: file a job that has a transport amount and do not mark it paid (or leave a purchase with a receipt waiting for payment).
2. On the **Functions** page, open **late-payments-alert** and press **Run now**.
3. Within a minute the Director's inbox gets the email (look in the spam folder the first time). Before 5:30 pm it is marked **[Test]**.
4. Open the function's log. A good run says, for example, *late-payments-alert: email sent to 1 address: KSh 4,700 unpaid (transport KSh 1,200, expenses KSh 3,500). Resend id ...*
5. Mark the test amounts as paid again. If you run it with nothing unpaid, the log says *nothing is unpaid, so no email* and no email is sent. That is correct.

---

## If the email does not arrive

Open the function's log. Each problem says what to do:

| The log says | What to do |
| --- | --- |
| *The late-payment email is not set up. Add ... under Netlify* | A setting from Step 2 is missing. Add it and redeploy. |
| *ALERT_EMAIL_TO has something that is not an email address* | Fix the address (a comma between addresses, nothing else). |
| *The Director has no email address in the app* | Someone must be made Director (Staff → the person → Make Director), and their profile must have an email address. Or set `ALERT_EMAIL_TO`. |
| *Resend answered 403: You can only send testing emails to your own email address* | The domain is not verified in Resend. Verify it (Step 1, point 3) and set `ALERT_EMAIL_FROM`, or send to the email address your Resend account was opened with. |
| *Resend answered 401 / 400 ...* | The key is wrong, was removed in Resend, or is a key without Sending access. Make a new one and replace `RESEND_API_KEY`. |
| *Could not read jobs / expenses: the database answered 401* | `SUPABASE_SERVICE_ROLE_KEY` is wrong. Copy it again from Supabase. |
| *nothing is unpaid, so no email* | Everything has been paid. Nothing to do. |
| No log line at all at 5:31 pm | Only the live (published) site runs it on its schedule. Check the function still shows its schedule in Step 3. |

A passing problem (the database or Resend not answering for a moment) is tried again by itself, up to three times, and the email is never sent twice.

---

## Changing it later

- **The time:** change the schedule in `netlify/functions/late-payments-alert.mjs` **and** `ALERT_CRON` in `netlify/lib/lateAlert.mjs` (and the 5:30 / 5:31 wording there). A test fails if the two schedules differ or no longer say 5:31 pm in Nairobi. Netlify reads the schedule in UTC.
- **The words:** `buildEmail` in `netlify/lib/lateAlert.mjs`. The test compares it with the message in this guide, so change both.
- **Who gets it:** `ALERT_EMAIL_TO`, or the Director's email in the app.

---

## Update 55: emailing a warning letter to the member

When the Director issues a warning letter (**Staff**, open the member, **Issue a warning letter**), the member is also **emailed** the letter as a PDF attachment. It is the same letter, on the Swahili Net letterhead (since update 56 it takes as many A4 pages as the words need), that they can open in the portal under **My profile → Warning letters**. The email is sent by a fourth Netlify function, **warning-letter-email**. It is not on a timer: the app calls it when the letter is issued, and when the Director presses **Send the email** (or **Send the email again**) on the member's page.

**The email is never required for the letter to work.** If it cannot be sent, the letter is still issued, the member still sees the notice in the portal, and the member's page tells the Director why the email did not go, with a button to send it again.

**You do not have to set this up to use update 55.** Until you do, letters work in the portal and the Director sees "The email was not sent" with the reason.

### What it needs, on top of the settings above

1. **A verified domain in Resend (this is the one that matters).** The late-payment email goes to the Director, who is usually the owner of the Resend account, so Resend's test sender is enough for it. A warning letter goes to **the member's own address**, and Resend only delivers to the account owner's address until your own domain is verified (the error is *You can only send testing emails to your own email address*). So: verify the domain (click by click under Step 1), and set `ALERT_EMAIL_FROM` to an address on it, for example `Swahili Net Solution <letters@swahilinetsolution.co.ke>`.
2. **An email address on the member's account.** The letter is sent to the address in the member's profile as it is **now**: the one they signed up with, so every member has one. If a profile somehow has none, the page says "This member has no email address on their account, so the letter could not be emailed. It is still in the portal."
3. **`SUPABASE_ANON_KEY`.** The public (anon) key, used only to check that the person asking is signed in and is the Director. **You normally do not need to add it:** the function also reads the `VITE_SUPABASE_ANON_KEY` the site is built with, which is already in Netlify. If the page says *Emailing letters is not set up yet. (missing: SUPABASE_ANON_KEY)*, add it (Supabase → Project settings → API keys → the `anon` / publishable key) and redeploy.
4. **`RESEND_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and the Supabase address** are the ones from Step 2 above; nothing new.
5. **Run `supabase/update-55-migration.sql`** (it gives the letter a record of when and to whom it was emailed) and **redeploy**, as always.

### What the member receives

**Subject**

```
Second written warning: SNS/HR/WL/2026/007 (private and confidential)
```

**Message** (the PDF is attached)

```
Dear Timothy,

Please find attached your second written warning (reference SNS/HR/WL/2026/007), dated 21 December 2026.

You can also read it at any time in the staff portal (https://snsjobcard.netlify.app): open My profile, then Warning letters.

Signing a copy of the letter confirms that you have received it. It does not mean that you agree with it. If you disagree, you may submit a written response within 7 days of receiving the letter.

This message and the letter are private and confidential.

Florian Musau
Managing Director, Swahili Net Solution

Ukunda Diani, Kwale County, Kenya | 0119 995 491 | swahilinet25@gmail.com
```

The name, the level (First / Second / Final written warning), the reference, the date, the days to respond and the signatory change with the letter; the words do not. A **reply** goes to the Director's own address (the one in the Director's profile), not to the sending address. The PDF is built on the server from the words stored on the letter, with the same code the portal uses, so the attachment is exactly what the member can download.

### Trying it

1. Make sure the member you are testing with has an email address you can read.
2. Issue a letter to them (or, to try it without issuing a new one, open a letter on the member's page and press **Send the email**).
3. The member's page, under **Warning letters**, says **Emailed to ... on ...**. Look in the spam folder the first time.
4. **Netlify → Functions → warning-letter-email → Logs** shows a line for every email that could not be sent (never the keys).

### If the email does not go

The member's page shows the reason on the letter. Each one says what to do:

| The page says | What to do |
| --- | --- |
| *Resend only delivers to the account owner until your own domain is verified ...* | Verify the domain in Resend and put an address on it in `ALERT_EMAIL_FROM` (click by click under Step 1, then Step 2), redeploy, then **Send the email again**. |
| *Resend did not accept the API key (RESEND_API_KEY)* | The key is wrong, was removed, or has no Sending access. Make a new one, replace `RESEND_API_KEY`, redeploy, send again. |
| *Resend could not be reached* | Wait a minute and press **Send the email again**. |
| *This member has no email address on their account* | This should not happen, because the address is the one the person signed up with. Fill it in in Supabase (**Table Editor → profiles → email**), then press **Send the email again**. The letter is in the portal meanwhile. |
| *This person's account no longer exists, so there is nobody to email* | The account was deleted. The letter stays on file with their name on it. There is nobody to email. |
| *Emailing letters is not set up yet. (missing: ...)* | The setting named is missing (see above). Add it and redeploy. |
| *Emailing letters is not available on this site (the Netlify function is not there)* | The site was not deployed from GitHub (a drag-and-drop of `dist` has no functions), or the deploy failed. See "Before you start". |
| *The email is taking too long. It may still arrive, so check before sending it again.* | Ask the member whether it arrived before pressing the button again. |
| *This letter has been withdrawn, so it is not sent.* | A withdrawn letter is not emailed. |

A passing problem (Resend or the database not answering for a moment) is tried again by itself, and the same email is never delivered twice for one try: each try carries its own number, so pressing **Send the email again** after a failure is a new, real attempt.

Only the **Director** can send a letter, from the screen or by calling the function: the function checks the signed-in person and refuses anyone else (an admin included).

