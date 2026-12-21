# Swahili Net Solution — Job Cards

A job card system for field visits: members file job cards, admins see and
manage everyone's, and either can generate a print-ready PDF. Built with
React + Vite, a Supabase Postgres database, and deployed on Netlify.

This replaces the earlier Claude-artifact version (which stored data in
Claude's own storage) with a real, independently hosted web app anyone on
your team can reach at its own URL.

---

## What you'll need

- A free [Supabase](https://supabase.com) account (the database + login system)
- A free [Netlify](https://netlify.com) account (hosting)
- A free [GitHub](https://github.com) account (recommended, for auto-deploys — optional, see the drag-and-drop alternative in Part 3)
- [Node.js](https://nodejs.org) 18+ installed on your computer, only if you want to run it locally before deploying (optional but recommended for testing)

Total setup time: roughly 20–30 minutes.

---

## Part 1 — Set up Supabase (the database)

1. Go to [supabase.com](https://supabase.com), sign up or log in, and click
   **New project**. Pick any name (e.g. "sns-job-cards"), set a database
   password (save it somewhere — you likely won't need it again, but keep
   it), and choose a region close to Kenya if offered (e.g. an EU or South
   Africa region will be faster than US).
2. Wait ~2 minutes for the project to finish provisioning.
3. In the left sidebar, open the **SQL Editor**, click **New query**, then
   open `supabase/schema.sql` from this project, copy its entire contents,
   paste it in, and click **Run**. This creates both tables, all the
   security rules, and the automatic behaviors (job numbering, first-signup-
   becomes-admin, etc.). You should see "Success. No rows returned."
4. Go to **Project Settings → API** (gear icon, bottom of sidebar). You'll
   need two values from this page in Part 2:
   - **Project URL** (looks like `https://xxxxx.supabase.co`)
   - **anon / public** key — on newer projects this may be labeled **Publishable key** instead (starts with `sb_publishable_...` rather than the older `eyJ...` format). Either works identically with this app.
5. Go to **Authentication → URL Configuration**. Under **Redirect URLs**,
   add:
   - `http://localhost:5173` (for local testing)
   - your future Netlify URL, e.g. `https://your-site-name.netlify.app`
     (you can come back and add this after Part 3 once you know the URL)

   This step is what makes the "forgot password" email link work — without
   it, Supabase will reject the redirect.
6. Optional but recommended for an internal team tool — go to
   **Authentication → Providers → Email** and consider turning **off**
   "Confirm email". With it on (the default), everyone must click a link in
   their email before they can log in, which is safer but adds friction for
   an internal tool where you already trust who's signing up. With it off,
   signup logs people in immediately. Either works with this app — it
   handles both cases.
7. Optional, for the live-sync feature (everyone's screen updates
   automatically when a job card changes) — go to **Database → Replication**
   and toggle on replication for the `jobs` table. If you skip this, the
   app still works perfectly; people just see new/changed jobs after their
   next action instead of instantly.

That's the entire backend. No servers to manage.

---

## Part 2 — Run it locally and test

This step is optional but strongly recommended before deploying, so you can
catch anything project-specific (like your Supabase settings) before your
whole team is using it.

1. Open a terminal in this project folder and run:
   ```
   npm install
   ```
2. Copy the example environment file and fill in your two Supabase values
   from Part 1, step 4:
   ```
   cp .env.example .env.local
   ```
   Then edit `.env.local` so it looks like:
   ```
   VITE_SUPABASE_URL=https://xxxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```
3. Start the dev server:
   ```
   npm run dev
   ```
   Open the URL it prints (usually `http://localhost:5173`).

### Testing checklist

Work through this in order — the first signup is special (it becomes admin),
so testing order matters:

1. **Sign up as yourself first.** Fill in the signup form and submit. If you
   left "Confirm email" on in Supabase, check your inbox and click the
   confirmation link before logging in. This first account is automatically
   the **admin** — you won't see a role picker anywhere; it's automatic.
2. **Log in.** You should land on the Admin Portal (Overview / All Jobs /
   Team tabs).
3. **Open an incognito window** (or a different browser) and sign up a
   second account — this one becomes a regular **Member**. Log in there and
   confirm you land on the Member Portal instead.
4. **File a job card** as the Member. Confirm it appears, with a job ID like
   `JC-0001`.
5. **Switch back to the Admin window** and check the **All Jobs** tab — the
   job you just filed should appear (refresh if you skipped the realtime
   step above). Confirm the **Overview** tab's stats and chart updated too.
6. **Promote your Member test account to admin** from the **Team** tab, and
   confirm the "Promote" button disappears and a role badge shows up next to
   their name. (They'll see admin features after their next login/refresh.)
7. **Print a job card**: open a job, click "Print / Save as PDF", and
   confirm your browser's print dialog shows a clean, formatted card. Try
   the batch print too (select a few jobs in All Jobs, then "Print
   selected").
8. **Test "Forgot password"** from the login screen with one of your test
   emails, and confirm the email arrives and the reset link logs you
   straight into your dashboard after setting a new password.
9. **Edit and delete** a job card from both the Member and Admin side to
   confirm both work.

If anything misbehaves, the browser console (F12 → Console tab) will
usually show the Supabase error message, which is the fastest way to
diagnose it.

---

## Part 3 — Deploy to Netlify

### Option A — GitHub-connected (recommended)

This gives you automatic redeploys every time you push a change — the
standard way to run a real site.

1. Create a new, empty repository on GitHub (don't initialize it with a
   README).
2. In this project folder:
   ```
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
   git push -u origin main
   ```
3. In Netlify, click **Add new project → Import an existing project**, choose
   GitHub, authorize it, and pick your new repository.
4. Netlify should auto-detect the build settings from `netlify.toml`
   (build command `npm run build`, publish directory `dist`) — leave them
   as detected.
5. Before deploying, click **Add environment variables** (or find this
   later under **Project configuration → Environment variables**) and add the
   same two values from your `.env.local`:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
6. Click **Deploy**. After a minute or two you'll get a live URL like
   `https://your-site-name.netlify.app`.
7. Go back to Supabase → **Authentication → URL Configuration** and add
   this real URL to **Redirect URLs** (Part 1, step 5) if you haven't
   already.
8. Optional: under **Project configuration → Domain management** in Netlify,
   you can add a custom domain, or just rename the free `netlify.app`
   subdomain to something friendlier.

From now on, any `git push` to `main` automatically redeploys the site.

### Option B — Drag and drop (fastest, no GitHub needed)

Good for a quick first deploy; you'll need to repeat the build step
manually for future updates.

1. Build the app locally with your real Supabase values already in
   `.env.local` (see Part 2, steps 1–2):
   ```
   npm run build
   ```
   This creates a `dist` folder with the finished site baked in.
2. Go to [app.netlify.com/drop](https://app.netlify.com/drop) and drag the
   `dist` folder onto the page.
3. Netlify gives you a live URL immediately.
4. Add that URL to Supabase's Redirect URLs list (Part 1, step 5).

---

## Sharing it with your team

Once deployed, just send everyone the Netlify URL — no file to email
around. Anyone can sign up; the first person becomes admin, everyone after
that is a Member until an admin promotes them from the Team tab.

---

## About that "nicer confirmation message"

Supabase's default signup/reset emails are plain and clearly
Supabase-branded. You can customize them under **Authentication → Email
Templates** in your Supabase project — edit the subject line and HTML body
for "Confirm signup" and "Reset password" to add your own wording or
styling. For a fully custom sender address (e.g. `noreply@swahilinet.co.ke`
instead of Supabase's default), you'd connect your own SMTP provider under
**Project Settings → Auth → SMTP Settings** — happy to help wire that up
once you've got one picked out.

---

## What changed from the artifact version

- **Real backend.** Data lives in a proper Postgres database with row-level
  security, not client-side storage — this is what makes independent
  hosting possible.
- **Real login.** Email + password via Supabase Auth, with server-side
  password hashing and rate-limiting (stronger than the previous
  browser-side PBKDF2 approach), sessions that persist across visits, and
  working "forgot password" (not possible in the artifact version).
- **No more admin code.** The first account created becomes admin
  automatically; admins promote teammates from the Team tab instead of
  everyone sharing a hardcoded access code.
- **Race-condition-free job IDs.** `JC-0001` style numbering is now
  generated by the database itself, so two people filing at the same
  moment can never collide.
- **Optional live sync.** Other people's changes can appear without a
  manual refresh (see Part 1, step 7).

## Project structure

```
src/
  App.jsx                  Auth state, data fetching, all handlers
  lib/
    supabaseClient.js      Supabase connection
    mappers.js             DB row <-> app object field mapping
    helpers.js             Formatting, constants
    profileComplete.js     What a "complete profile" means, who is held to it, and who has not finished (updates 50, 51)
    faultReport.js         Which job types ask for the reported fault and how it was solved, and what the form shows (updates 52, 53)
    theme.js               The two colour modes (Light and Dark), the default (Light) and how a choice is remembered (updates 52, 53, 54)
    codeOfConduct.js       The words of the Code of Conduct (one entry per version), what a signature has to look like, who has signed (update 54)
    apHosts.js             What an AP host needs, the same-serial-number rule, searching and sorting (update 54)
    warningLetter.js       The rules of a warning letter: the words, the limits, the choices, who is in which standing (update 55)
    letterLayout.js, letterPdf.js, letterFile.js   Sets the letter on one A4 page, writes the PDF, and makes the file that is downloaded, printed and emailed (update 55)
    letterApi.js           Asks the server to email a letter (update 55)
    useModal.js            The keyboard side of pop-up windows: the cursor stays inside, Escape steps back (update 55)
  components/
    Auth.jsx                Login / signup / forgot / reset password
    Header.jsx, shared.jsx  Layout & reusable UI pieces
    ProfileBanner.jsx       The "Please update your profile" notice on a member's dashboard (update 50)
    ThemeMenu.jsx           The colour-mode menu in the header (update 52)
    CodeOfConduct.jsx       The Code as a page, the Agree / Disagree reader, the tab in My profile, the notice and the admin's badges (update 54)
    ApHosts.jsx             Customers > AP Hosts (update 54)
    CustomerViewModal.jsx   Look at a customer without being able to change them: what a member sees (update 54)
    JobForm.jsx, JobsTable.jsx, PrintViews.jsx
    WarningLetters.jsx      The member's notice and Warning letters tab, the Director's list of a member's letters, the standing chips (update 55)
    WarningLetterForm.jsx   The Director's form: Option A, B or C, the nature of the concern, the blanks, with the letter beside it (update 55)
    LetterViewer.jsx, LetterPreview.jsx   A letter as a window with Download and Print, and the letter drawn as a page (update 55)
    TeamList.jsx            The admin's staff list, with the "Profile incomplete" badge (update 51)
    MemberDashboard.jsx, AdminDashboard.jsx
netlify/
  functions/                The Netlify Functions: two behind automatic WhatsApp sending (update 49), the scheduled 5:31 pm late-payment email, every day (updates 52, 53), and the warning-letter email (update 55)
  lib/                      What they do, written so that it can be tested without Netlify
supabase/
  schema.sql                Run this once in the Supabase SQL Editor
WHATSAPP-SETUP.md           Step-by-step guide to automatic WhatsApp sending (optional)
EMAIL-ALERT-SETUP.md        Step-by-step guide to the 5:31 pm late-payment email, which goes every day, and (update 55) to emailing a warning letter to the member (optional)
```

## Update 35

- **Stock In** is a drop-down entry: click the item box, pick the item, enter the quantity (the price fills in from the catalogue). "Add another item" adds a line. The long list is gone.
- **ONU / XPON router log**: items ticked as *Field device* in the Item Master ask "New installation or Replacement?" when issued from Stock Out. A replacement must name the customer, chosen from the customers in the system. Stock > "ONU / Router log" lists them and flags customers replaced more than once.
- **Field Visits** (Sales & Marketing staff, and an admin tab): record places visited for marketing and site surveys; see visited, most visited, need to visit and need to revisit, with suggested next places and a route by area.
- **Data & Backup** (admin): back up everything to one Excel file on this computer, export to Excel, import a customer list, or restore a backup. A banner reminds the admin when the last backup is more than 7 days old.
- "Pigtails" is removed from the item list.

To apply: run `supabase/update-35-migration.sql` in the Supabase SQL editor FIRST (safe to run twice), then push the code. A fresh database is built with `supabase/schema.sql` (the same file as `job-card-rebuild.sql`), then `job-card-restore-stock-history.sql` once the first admin exists.

Logic tests: `npm test`.

## Update 36

- **Customers (admin):** rows are numbered, there is an **Edit** icon next to View, Print and Delete (it opens the same form the sales team uses), and the Status column is gone. The package is called **Package installed** everywhere (it used to say "Package requested" / "Interested package").
- **Settings** (team access code, commission rate) now open from your own profile: click your name at the top right, then the **Settings** tab. There is no Settings tab on the dashboard any more.
- **Employee numbers:** Team tab > **Assign employee numbers** gives every team member without one a number: SNS001 to the Director, SNS002 to the admin who presses the button, everyone else a random number from SNS003. Numbers already given never change, so it is safe to press again when someone new joins. An admin can also type a number into someone's profile (format SNS001, unique). Only an admin can change a number.

To apply: run `supabase/update-36-migration.sql` in the Supabase SQL editor first (after update 35), then deploy the code. In the app, make sure the Director is set (Team tab > Make Director), then press Assign employee numbers.

Removed from the package: the old `employee-number-and-service-fix-migration.sql`. It made employee numbers compulsory, which no longer suits the new sign-up flow.

## Update 37

- **Customer-list import** now reads only **Name** and **Phone**; every other column in the file is ignored, and location, package and the rest are filled in inside the system afterwards. (The earlier version also tried to fill a `status` column on customers, which the database no longer has, and failed with "Could not find the 'status' column".) Imported customers are recorded by the admin who imports them and never earn commission. The template is just Name and Phone.
- **Import and restore cope with columns the database does not have:** the missing column is skipped and reported on screen, instead of the whole job failing. Columns needed to link records (or required for a customer) are never skipped silently.

## Update 38

- **Log a service works again.** The database requires every expense to have a category; a purchase picks one from a list but a service has none, so every service was refused ("Failed to submit service request"). Services now get the category **Service**, both in the app and as a database default. The database part can be applied on its own, with no deploy: run `supabase/update-38-migration.sql`.
- **Locations added:** Mvindeni, Diani Market, Kalipso, Nyumba Tatu, Mkwakwani (Darad was already listed). They appear in the customer, job and complaint forms and in transport from/to.
- **Packages added:** Swahili 25 Unlimited (KSh 3,350) and Swahili 30 Unlimited (KSh 2,850), in speed order before "Not sure yet". The price is shown next to the name in the package list; only the package name is saved on the customer.

## Update 39

- **Site surveys record a GPS location.** When a member picks **Site Survey** as the job type, a "GPS location at the site" section appears as the **last input** of the form. It is **required** when filing: the member taps *Record GPS location* while standing at the site and the phone supplies the position (it cannot be typed in). The coordinates, accuracy and time are shown with an *Open in Maps* link, and the survey cannot be filed until a location is recorded. A rough fix (over 100 m) is flagged so it can be retaken outdoors.
- Admins handing a survey to someone are not asked for a location (they are not at the site). Editing an existing survey shows the saved location and lets it be recorded again, but does not force it, so older surveys stay editable from the office. The location appears in the job's detail/print view with a link to the map.
- The database enforces it too: a member cannot file a site survey without a location even by bypassing the app. Run `supabase/update-39-migration.sql` before deploying (safe to re-run).

## Update 40

**To apply:** (1) run `supabase/update-40-migration.sql` in the Supabase SQL editor first (safe to run again), (2) make sure the Director is set (Team tab > Make Director), because only the Director can approve leave, (3) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains this update.

- **Complaints removed from the member portal**, completely: no Complaints card, no Report a complaint form, nothing loaded for members. Old complaint records stay in the database and in backups. (The separate mobile app still has its own complaints screens.)
- **Profile pictures** for everyone (My profile > Add picture). Pictures are cropped square and shrunk to about 30 KB before upload and show in the header, the Team list and the staff page. Only the owner can change theirs; an admin can remove one.
- **Employee number** is read-only in everyone's own profile (it is given by the admin). **Bank details** (bank name, account number, optional account name and branch) sit in their own table: only the owner and admins can read them. They are not included in backups, on purpose.
- **Packages:** Swahili 8 Unlimited at KSh 1,500 added, and Swahili 30 Unlimited is now KSh 3,850 (this matches the website). New customers still start on 10 Mbps.
- **Backup banner is shared.** The last backup date now lives in the database, so when any admin presses Back up now the banner disappears for every admin (it updates live, without a reload). It shows who made the last backup.
- **Retrieved routers** (new tab for admins; a card for Technical members): date, customer (from the system or typed), router and serial/MAC, **reason** (Failed to pay with the amount owed, Customer requested, or Other with an explanation), condition, accessories, who retrieved it. Admins then mark what happened: In store, Under repair, Re-issued or Written off, with a note. Technical members can record and see their own entries; only admins change the status or delete.
- **Who recorded a customer.** In Customers: a **By staff member** view (click a person to see everything they recorded), a Recorded by filter, a pencil in each row to change the person, tick boxes to hand many customers to one person at once, and Recorded by on the edit form. The customer-list import can record under a chosen person, or read a "Recorded by" column in the Excel file (names, usernames or employee numbers; names that are not found are listed, never guessed). **Imported customers never earn commission**, even after they are handed to someone: they carry an Imported flag that the commission figures, reports and member totals all respect. The update also stops members from changing commission status or who recorded a customer.
- **Leave** (My profile > Leave, for every staff member): 21 days a year, the leave year starting 1 August (2026 is Aug 2026 to Jul 2027), at most 3 days in a calendar month, approved by the Director only. The member sees days used, waiting and left, applies with a live check that explains any refusal in words, and can cancel pending leave (or approved leave that has not started). Sundays never count; Saturdays count (a switch in Leave > Policy & holidays); public holidays the Director adds do not count, and one button adds the Kenyan public holidays for the leave year (fixed days, Good Friday, Easter Monday and the Sunday-to-Monday rule; Eid and announced days are added by hand). A request cannot cross 1 August (send two). The **Leave** tab for admins shows requests (only the Director sees Approve and Reject; rejecting needs a reason the member sees), who else is away on those dates, everyone's balance, who is away now and soon, and lets the Director record leave, adjust days, and change the policy. The Director's own leave is approved automatically. **The rules are enforced in the database**, so they hold even if someone bypasses the app.
- **Opening leave balances:** Gideon 6 days and Alex 5 days (leave year 2026) are applied by the SQL when each name matches exactly one person. If either is not applied, the SQL says so, and the Director sets it from Leave > Balances > Adjust days.
- **Staff page** (Team tab: click a name or Details): picture, contact, employee number, personal details, bank details, leave balance and history, customers recorded, recent jobs, and counts of purchases, visits and routers.
- **Closed a gap found on the way:** members could change their own Director, Team Lead and department fields by calling the database directly. Only admins can now.
- Backup and restore include the new data. Restoring leave records and public holidays needs the Director; a leave record the rules refuse is skipped and reported.

## Update 41

**To apply:** (1) run `supabase/update-41-migration.sql` in the Supabase SQL editor (after update 40; safe to run again), (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 and 41.

- **Staff** (the old Team tab): click **anywhere in a person's row** to open their page. **Promote, Make Director, Department and Make Team Lead** moved onto that page, under **Role & access**. Promote and Make Director ask for confirmation first (the Director one names who stops being Director). The list gets a search box once there are more than six people.
- **Leave** moved onto the Staff page, as a button right after **Assign employee numbers**, with the count of requests waiting.
- **Field Visits** moved into **All Jobs**, as a button just before **File a job**. The search box, filters and buttons in that row were made compact so they sit on **one row** on a desktop screen (screens narrower than about 1130 px wrap onto two rows).
- **Data & Backup** moved into the profile window (click your name): **My profile, Leave, Data & Backup, Settings**. The backup reminder opens it.
- **Retrieved Routers** moved to the **Stock** page, right after **Need Reorder**, and now **adds to stock**. Pick the router from the stock list when recording it (Technical members see the router items too). Recording one adds a Stock In of 1, labelled "Retrieved from <customer>" at KSh 0; correcting the record corrects the stock; **Written off** takes it out with a Stock Out (and changing your mind brings it back); deleting the record removes its stock rows. The stock list shows how many returned routers are in the store, for example "5 (↩ 1)". Re-issuing a router to a new customer is still an ordinary Stock Out, so it shows in the ONU / Router log. The router items need **Field device** ticked in the Item Master. The database does this, so technicians still cannot read or change stock themselves.
- **Expenses/Purchases summary:** This week and This month cards (paid, approved and to be paid, waiting for approval), and a Weekly/Monthly explorer with arrows showing the totals by category and **who spent what**. An expense counts on its purchase date (or its request date until it is bought); rejected requests are left out.
- **Transport:** new design, with **Daily report** and **Monthly report** buttons. A report opens as a **full page** (not a pop-up): the total, trips, paid and not yet paid, **Who spent what**, day by day (monthly), and every trip, with **Print** and **Download Excel**. Marking someone as paid stays on the Transport tab. The Commission report is unchanged.
- **Team became Staff** in the tab, hints and messages.
- Backup and restore carry the stock links, so restoring does not add a second Stock In.

## Update 42

**To apply:** deploy the code. There are **no database changes** this time.

- **Transport report:** **Day by day** and **Every trip** start closed and open when you click them. The main "Who spent what" table is always on show. A printout includes both sections even when they are closed.
- **Commissions:** **View Report** now opens a **full page** (not a pop-up) with the whole month: who earned what, the total, paid and not yet paid, and every customer recorded, with month arrows, **Print** and **Download Excel**. Imported customers and staff who do not earn commission (admins) are not counted. The old pop-up report was removed.
- **All Jobs:** the first row holds the search box, the filters, **Overdue jobs** (it was "Overdue only") and then **Field visits**. **File a job** and **Assign new job** are on a row of their own underneath (Print selected joins them there).
- **Main tabs** now span the full width: one row on a desktop screen; on a phone they wrap and each row stretches to fill.
- **Expenses/Purchases:** under the summary, the list is a closed section called **All expenses/purchases**. It shows how many items there are and how many are waiting for approval, and opens when clicked.

## Update 43

**To apply:** (1) run `supabase/update-43-migration.sql` in the Supabase SQL editor (safe to run again), (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 43.

- **Marking commission as paid is Director-only**, in the app and in the database. Other admins can still see every status, import customers, edit customers and hand customers to staff; only changing a customer's "paid" date needs the Director. (Before, any admin could.)
- **Commission report > Every customer recorded:** each staff name is one closed row (name, number of customers, their commission). Click the name, or anywhere on the row, to open that person's customers. The Director gets a single **Mark as paid** in the Status column of that row: one click and Confirm, and every unpaid customer under that name shows **Paid**. The button marks exactly the customers shown, so it works for whichever month you are viewing, and it never touches customers already paid. A part-paid person shows "3 of 7 paid" and still has one button for the rest. A printout shows every customer and no buttons.
- **Commissions tab:** its Mark as Paid is Director-only too (everyone else sees "Director only"), and it now pays exactly the customers listed, not whatever was recorded since the page was opened.

## Update 44

**To apply:** (1) run `supabase/update-44-migration.sql` in the Supabase SQL editor (safe to run again; apply the earlier updates first), (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 44.

- **Saturdays no longer count as leave days** (Sundays never did). Requests still waiting are counted again without their Saturdays; leave already approved is left exactly as approved. The Director can still switch Saturdays back on under Leave > Policy.
- **Contract agreement** in every profile: **My profile** shows your own, read-only; the **Staff** page shows anyone's. **Only the Director can create or change a contract**, in the app and in the database. A contract has a type (1 year, or short term), a start date, a term in months, "renewed on completion", and notes. A contract that renews shows its current period and the next renewal, and every change is kept in a history. The Staff list shows each person's contract at a glance.
- **Annual leave is only for staff on a 1-year contract.** Someone on a short-term contract (or with no contract on file) has no Leave section, no "My leave" card and no leave days, and the leave desk shows them as Not eligible. Their leave **records are kept**, so when the Director changes the contract to a 1-year term the days appear and the balance is the old records, not a reset. Changing a contract that adds or removes leave asks for confirmation first.
- **The current contracts are entered by employee number:** SNS003, SNS004, SNS005 and SNS008 on a 1-year contract from 1 Aug 2026; SNS002 on a 1-year contract from 1 Nov 2026; SNS006 and SNS010 on a 3-month contract from 1 Jul 2026, and SNS007 on a 3-month contract from 4 Aug 2026, all renewed on completion. An employee number that does not exist is skipped. Existing contracts are never overwritten when the update is run again.
- **No contract on file means no leave.** That includes the Director (SNS001) until a contract is entered on the Staff page.
- Leave requests still waiting from someone on a short-term contract are closed with the reason. Leave that was already approved is untouched.
- Backup and restore include contracts (restored by the Director, before leave).

## Update 45

**To apply:** (1) run `supabase/update-45-migration.sql` in the Supabase SQL editor (safe to run again), (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 45.

- **The Imported tag is gone** from the Customers tab, the By staff member view (no more "N imported"), the staff page, and the member's own customer list (a customer that earns no commission shows a dash). The "Imported (no commission)" filter is gone too. **Commission itself is unchanged:** customers that came in through the customer-list import still never earn commission; they are simply no longer tagged.
- **Editing "recorded by" is removed, completely:** no pencil on a customer row, no tick boxes or "assign to" bar, no "Recorded by" field on the customer edit form, no "record these customers under" choice or "Recorded by" column when importing a customer list (imports are recorded under the admin who imports them), and the database function behind it is gone. Who recorded each customer is still shown, you can still filter by it, and the By staff member view still works.
- **Who recorded a customer is now fixed in the database,** for everyone including admins and the Director: nobody can change it through the app. Customers can still be recorded, imported or restored with their recorder, and a genuine mistake can still be corrected in the Supabase SQL editor.

## Update 46

**To apply:** (1) run `supabase/update-46-migration.sql` in the Supabase SQL editor (safe to run again; apply the earlier updates first; it also puts the existing stock figures right and prints a short notice of what it changed), (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 46.

- **The rule:** a retrieved router counts in the current stock only when it is **working**, **in the store** and **linked to a router item** in the stock list. Faulty and damaged routers are never counted. Neither are routers under repair, used again or written off. The database applies the rule itself, whoever records or edits the router (technicians included), so the stock cannot drift away from what the screen says.
- **What was going wrong:** every retrieved router was added to the stock whatever its condition, so a faulty or damaged one added 1 as well; changing a router to faulty afterwards left it counted; "Under repair" still counted and "Re-issued" did not take the router out; a router saved without a router item was silently left out; the form pre-selected the first router item (Router (ONU)), so a router could be added to the wrong item; the Stock page did not reload when a technician recorded a router; and the "(↩ n)" mark in the summary counted faulty routers.
- **Routers remaining (Stock > Summary):** a new panel at the top, one card per router item (the items ticked **Field device**). The big number is what you can install today, with the sum behind it: **Bought new + Retrieved (working) − Issued (− Written off) = Remaining**. Under it: how many of the remaining are retrieved routers that are working and ready to use, and **Not counted: faulty / damaged / under repair**. The table below has new **Retrieved** and **Issued** columns and the same current stock. The Retrieved Routers tab shows the remaining numbers across the top, and Need Reorder uses the same figure.
- **Recording a retrieved router:** you now choose the router (there is no default), and a line under **Condition** says what saving will do before you save it: green "Counts in the stock: XPON Router goes up by 1", or amber "Not counted in the stock, because it is faulty". Technicians see the same line. Every router in the list has a badge: **Counted in stock**, **Not counted: faulty / damaged / under repair**, **Not linked to a stock item**, **Used again** or **Written off**.
- **Faulty and damaged routers** stay on the list but are not counted. When one is repaired, press **Repaired: now working** and it is added to the stock (or Edit it and set the condition to Working).
- **A retrieved working router can be used in a new installation:** press **Use in installation** on it (new installation or replacement, the customer for a replacement, the technician, the date). That records the Stock Out and marks the router **Used again** in one step, so the stock goes down by 1 and the router stops showing as ready. In **Stock Out**, picking a router item now asks **Which router?**: **Bought new** or **A retrieved router** (it lists the ready ones with their serial and customer). Those Stock Outs carry a **Retrieved** tag, in Stock Out and in the ONU / Router log. **Undo re-issue** reverses one made by mistake.
- **Router items:** the **Router items** button (Item Master, and the Routers remaining panel) lets you tick which stock items are routers, several at once. The panel and the Retrieved Routers form follow straight away; no need to sign out and in.
- **Status pop-up:** In store, Under repair or Written off. **Re-issued** is no longer chosen by hand (use Use in installation). Older "Re-issued" records show as "Used again (older record)" and are left exactly as they were, so their stock keeps following the Stock Out you recorded. **Under repair no longer counts in the stock** (update 41 said it did).
- **Records already in the system:** the migration takes faulty, damaged and under-repair routers off the stock list, and removes the "in and out" pair of a faulty router that had been written off. Working routers that were saved **without** a router item are **not** guessed at; the panel and the list offer **Link it** / **Link to stock**, with the likely router item already chosen. If some routers were saved against the wrong router item (the old form pre-selected the first one), open **Edit** and choose the right one: the stock moves with it.
- **ONU / Router log:** a router thrown away (written off) is no longer listed as a device handed to a customer.
- Backup and restore carry the new link between a router and the Stock Out that used it.
- **Not new:** removing a staff member who recorded a Stock In (the automatic one for a retrieved router included) is still refused by the database, as before; reassign or keep the profile instead.

## Update 47

**To apply:** (1) run `supabase/update-47-migration.sql` in the Supabase SQL editor (safe to run again; apply the earlier updates first), (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 47.

- **Technical members can now ask for purchases.** Everyone whose department is **Technical** gets **Submit a purchase** and **My Expenses/Purchases** in their portal, the same two cards a Team Lead has. A person chooses their department when they sign up and an admin can change it from **Staff**, so who has this follows the department straight away. Nobody can move themselves into Technical: the database only lets an admin change a department.
- **Nothing else about expenses changed.** A request goes to the Director, who approves or rejects it. Once it is approved the member buys the item and attaches the receipt, and the Director marks it paid. A member sees only their own requests and can withdraw one only while it is still Requested. Team Leads in other departments (Sales, for example) keep it exactly as before.
- **"Log a service" is not added.** It stays an admin job (it pays someone outside the team). It is not in the technical portal, and the database refuses a service from anyone who is not an admin, even if someone sends it directly.
- **Two gaps closed on the way.** They applied to Team Leads already and would now have applied to the whole Technical department. Neither changes what the screens do; they only stop someone who talks to the database directly from skipping the Director.
  - A member's new request is always a plain request. It could be filed already **Approved** or **Paid**, or with a receipt or an approver filled in; it now cannot.
  - When a member attaches a receipt to an approved request, nothing else on it can change: not the amount (this was already locked), the description, the payment date or who approved it.
  - Admins are not affected, and restoring from a backup still works.
- The **Staff** page now says "Technical members and Team Leads can submit purchases", and the hover text on **Make Team Lead** notes that technical members already can.

## Update 48

**To apply:** (1) run `supabase/update-48-migration.sql` in the Supabase SQL editor **before** you deploy (safe to run again; apply the earlier updates first), (2) deploy the code. Do them in that order: until the new table exists, no receipt can be saved, every customer shows as Inactive, and the backup download stops with an error. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 48.

- **Send a receipt from any customer.** Under **Customers**, click a customer **anywhere on their row**. The row opens and shows **Send receipt**, whether the customer is **Active** or **Inactive**, their WhatsApp number, and the receipts already sent to them. The buttons on the right of the row (View, Edit, Print, Delete) and the "recorded by" name still do their own jobs and do not open the row; selecting text in a row (to copy a phone number) does not open it either.
- **The steps:** **Send receipt** → paste the M-Pesa message → **Submit** → check what was read → **OK** → see the receipt and the WhatsApp message → **Send**. WhatsApp opens on the customer's number with the message ready, and you press Send there. When the receipt is saved the screen says so and shows the customer as Active.
- **The date and time on the receipt are the exact ones in the M-Pesa message** (for example "21/11/26 at 05:50 PM" gives "21 Nov 2026 05:50 PM"), always in Kenya time, whatever the time zone of the computer or phone. Date and time are not typed by hand. The message is read for the code, the amount, the date and time, who paid and the account number, in the usual wordings (KES or Ksh, 2 or 4 digit year, 12 or 24 hour clock, pasted with line breaks). A message that cannot be read, that says the payment was reversed or failed, that holds two messages, that has a date that does not exist, or that is dated in the future is refused with a plain sentence saying what is wrong.
- **The note on the receipt**, under the invoice table: "Your internet subscription is valid for 30 days from the date of payment." with a line under it, "Valid until 21 Dec 2026, 05:50 PM." The same note and date are in the WhatsApp message. The receipt is the same design as before (including the INVOICE watermark; if you want it gone, it is one line, `SHOW_WATERMARK`, in `src/lib/receiptLayout.js`). *(The wording of the note changed in update 49: see below.)*
- **Active and Inactive are worked out by the system, never typed in.** A customer is **Active** from the moment a receipt is sent until **30 days** (30 x 24 hours) after the payment on that receipt, and **Inactive** after that, or if no receipt was ever sent. The 30 days count from the payment time in the M-Pesa message, not from the day the receipt was sent. Nothing has to be switched off: the status changes by itself at that exact moment. If someone pays again before their 30 days are over, the new 30 days start from the new payment (they are not added to what was left). Paying for more than one month is not handled yet, as agreed. Everyone starts as **Inactive** until their first receipt. *(Update 49 changed this: the subscription now runs through an expiry date, and paying early keeps the days that were left. See below.)*
- **Where you see it:** a **Subscription** column in the customer list, **All / Active / Inactive** buttons with counts above it, the status and end date when a row is opened ("Until 21 Dec 2026 · 28 days left", "Ends today at 05:50 PM", "Ended 3 days ago"), and a **Subscription** line in the customer's View window. Days are counted on the Kenya calendar.
- **Invoice numbers** run in the same style as before: the month of the payment, a slash, a running number. The screen suggests the next one after the highest used (the first is **11/1008**, after 11/1007) and you can change it on the check step. An invoice number can be used only once. *(The format changed in update 49 to SNS/26/1008: see below.)*
- **One payment, one receipt.** The database refuses a second receipt for the same M-Pesa code, so pasting the same message twice cannot switch a customer on twice. The screen says which receipt it was already sent under. It also gives gentle heads-ups, without stopping you: the name on the payment is not like the customer's (someone may have paid for them), the payment is more than 30 days old (the customer would stay Inactive), or the customer is still Active (the new receipt starts 30 days from the new payment).
- **Receipts are kept and cannot be edited.** Every receipt sent is recorded with the exact payment time, and a copy of the PDF is kept. In the opened row you can open the PDF, **Resend** it on WhatsApp, and see all of a customer's receipts. A mistake is put right by deleting the receipt and sending the correct one: **only the Director can delete a receipt**, and doing so can switch the customer back to Inactive. A receipt stays on record if its customer is later deleted. Only admins can see or send receipts (staff who are not admins see nothing).
- **WhatsApp, and what a web page cannot do.** A web page cannot press Send in WhatsApp for you, and WhatsApp's ordinary link can carry text but not a file. So the message carries a **link to the PDF**; the customer taps it and the receipt opens (and can be saved). The customer's subscription starts when the receipt is saved in the app (when you press **Send** here), not when you press Send inside WhatsApp. Sending the PDF itself, automatically, needs the WhatsApp Business API (a paid service that Meta must approve); it can be added later, together with email (the records already allow "email" as a way of sending). If your browser blocks the WhatsApp window, the receipt is still saved and an **Open WhatsApp** button is shown. *(Update 49 adds the WhatsApp Business API, which sends the PDF itself: see below.)*
- **The PDF link is public but cannot be guessed.** It is kept in a new storage folder, `customer-receipts`, under a long random name (anyone who has the link can open that one receipt, which is what lets it open for the customer without a login). The folder accepts only PDFs of 1 MB or less and only admins can add to it.
- **Customers with no usable phone number** cannot be sent a receipt: the row says so and offers **Edit customer**. A Kenyan mobile number written the usual ways (0712 345 678, +254 712 345 678, 254712345678, with a name or a note beside it, or two numbers separated by / or a comma: the first real one is used) becomes the WhatsApp number. A number from another country is used only when written with its + and country code. Nothing is guessed, so a typing slip never sends a receipt to somebody else.
- **Backup and restore** include the receipts (sheet **Customer Receipts**, restored after the customers). The PDF files are not inside the backup file, so a restored receipt has its PDF made again from its own details (it is always the same page) each time it is opened or resent.
- **Smaller things:** on a phone the opened customer stays in view when the table is scrolled sideways; the receipt on the send screen can be opened larger (**View full size**); the send screen is full screen, works in light and dark, and Escape or the arrow goes back without sending anything; deleting a customer says that their receipts stay on record; a harmless duplicate-setting warning in the build output is gone.

## Update 49

**To apply:** (1) run `supabase/update-49-migration.sql` in the Supabase SQL editor **before** you deploy (safe to run again; apply the earlier updates first), (2) deploy the code. Do them in that order: until the migration has run, a receipt cannot be saved (the new expiry date has nowhere to go). A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 49. (3) **Optional:** to have receipts sent automatically on WhatsApp, follow `WHATSAPP-SETUP.md` (about 45 minutes, mostly in Meta's screens). Until you do, the app works as it did in update 48 and WhatsApp opens for you to press Send.

Automatic sending runs as two Netlify Functions (the new `netlify/` folder, set up in `netlify.toml`), which Netlify builds when the site is deployed from GitHub (Part 3, Option A). A drag-and-drop of the `dist` folder (Option B) has no functions: it keeps working, with WhatsApp opened by hand.

- **Automatic sending on WhatsApp (Meta's WhatsApp Business API).** Once it is set up, **Send receipt → OK** shows the receipt and the exact message, and **Send on WhatsApp** sends them to the customer **from the business WhatsApp number, with the PDF attached**. You no longer press Send in WhatsApp. The receipt is saved first, then the screen shows the message moving through **Accepted by WhatsApp → Sent → Delivered → Read**, and updates by itself.
- **When WhatsApp says no**, the receipt stays recorded and the customer stays Active. The screen says in plain words what went wrong (a number that is not on WhatsApp, an expired token, a template problem, too many messages) and offers **Try again** and **Open WhatsApp instead** (the update 48 way). If the server gets no answer in time, it says "It is not certain that the WhatsApp message was sent" and asks you to **Check status** before sending again, so that a customer is not sent two. **Open WhatsApp myself instead**, under the message, lets anyone use the manual way for one receipt.
- **What it needs** is in `WHATSAPP-SETUP.md`: a Meta app and the business number, a token that does not expire, one approved message template (`sns_payment_receipt`, a Utility template with the PDF in its header; the guide gives the exact wording), six settings in Netlify and one web address in Meta for delivery news. **Customers → Set up WhatsApp sending** checks each step and says what is missing. WhatsApp only lets a business open a conversation with an approved template, which is why the wording of the message is fixed.
- **A message log.** Every message handed to WhatsApp is recorded (new table `receipt_messages`): who it went to, WhatsApp's own id for it, and how far it got, with the reason if it failed. A customer's receipts show their status, and **Resend** asks first when a receipt was already delivered. Only admins can read the log and only the server writes it. WhatsApp's delivery news arrives at `/.netlify/functions/whatsapp-webhook`, is checked against the app secret (so nobody else can send fake news), and a message only ever moves forward (read beats delivered beats sent) whatever order the news comes in.
- **No double sends.** A double click sends one message; a message for the same receipt handed over less than a minute ago blocks another; one person can start at most 300 sends an hour. Only admins can send, and the access token and the service key stay in Netlify, never in the app.
- **Costs and limits.** Meta charges for each delivered message (a Utility template at Meta's rate for Kenyan numbers; failed messages are not charged), and **a resend is a new message**. A new Meta account can start conversations with 250 different customers a day until the business is verified (then 2,000, growing by itself). The app **does not read customers' replies**: they go to Meta's API, so give customers a number to write to. Details and links are in `WHATSAPP-SETUP.md`.

- **Paying early keeps the days that were left.** If a customer pays again before their subscription has ended, the new 30 days start from the end of what was left, and the check step suggests that date. Example: Amina's subscription runs through 10 Dec 2026; she pays on 21 Nov 2026, with 19 days left; the new receipt expires on **9 Jan 2027** (10 Dec + 30 days), and the screen says so. A customer who pays after their subscription ended gets 30 days from the payment, as before. Only receipts for payments made **earlier** than the one being sent count, so a payment entered late is judged as it was on the day.
- **The expiry date can be edited.** The system only knows about receipts sent through it, so for a customer who still had days left from before the system (the few who pay early) the **Subscription expires on** box on the check step can be changed: pick the date. The calendar will not offer a day on or before the payment day, or more than 1,830 days (about five years) after it, and the screen explains in plain words when a date is not acceptable. It questions, without stopping you, a date under 30 days or over 100 days after the payment, or one that has already passed (the customer would stay Inactive). **Use the suggested date** puts the suggestion back. For a customer with no earlier receipt in the system, the screen reminds you of this and says what to choose: the date their old subscription would have run out, plus 30 days. The date you choose goes on the receipt, into the message and into Active / Inactive.
- **Active through the whole expiry day.** A customer is Active through the end of the expiry date (Kenya time) and Inactive from the next midnight. The status reads "Until 9 Jan 2027 · 47 days left", "Ends today (9 Jan 2027)" or "Ended 3 days ago (…)". The migration moves every receipt from update 48 (which ended at an exact time of day) to the date it ended on, so nobody switches because of this update, except that their last day now lasts until midnight.
- **Invoice numbers: SNS/26/1008.** The number is **SNS**, the last two digits of the year of the payment (Kenya time), and a running number that goes up by one with every new invoice. The first one is **SNS/26/1008**, after 11/1007. In January 2027 the numbers become SNS/27/…, and the running number carries on (SNS/26/1030 is followed by SNS/27/1031), it does not start again from 1. Receipts sent earlier keep their old numbers (11/1007 and so on) and those numbers still count when the next one is worked out. The suggestion can be changed on the check step; capitals are added for you ("sns/26/1008" and "SNS/26/1008" are the same number); a number can be used only once. The PDF is named `Receipt-SNS-26-1008.pdf`.
- **The note on the receipt.** It now reads "Your internet subscription is valid for 30 days." with "It expires on 9 Jan 2027." on the line below, and the WhatsApp message says "Your internet subscription is valid for 30 days and expires on 9 Jan 2027." The date is the real expiry date, so it is later than 30 days after the payment when days were carried over. Receipts already sent keep the PDF they were sent with.
- **Not changed, on purpose.** A receipt is still never edited once it is sent: to correct one, the Director deletes it and it is sent again (the new receipt costs a new WhatsApp message). A customer who pays for more than one month at once is not handled automatically: set the expiry date by hand (the receipt then still says "valid for 30 days", and the date is the real end). Every receipt covers 30 days; the approved WhatsApp message says so, so a receipt for any other length is not sent automatically and the screen offers the manual way. The Excel backup includes the receipts and their expiry dates, but not the message log (it is a record of deliveries, and a restore starts with an empty one).

## Update 50

*Update 51 changed two things in this update: the SHA number is no longer required (12 fields, not 13), and the admin's staff list now shows who has not finished. Read this section together with Update 51 below.*

**To apply:** (1) run `supabase/update-50-migration.sql` in the Supabase SQL editor **before** you deploy (safe to run again; apply the earlier updates first), (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 50. The migration changes nobody's profile and no job: it only adds the rule below to the database. **Tell your team before you deploy:** every member whose profile is not complete will see the new banner straight away and cannot file a job until they have filled it in (about five minutes: 13 fields, including a profile picture and the bank details).

- **A banner for members who have not completed their profile.** At the top of the member's dashboard, on every page of it: **"Please update your profile"**, then "You cannot file a job until every field in your profile is filled in. Still missing: Gender, Date of birth, National ID number and 7 more." (the first three still empty, then how many more; when four or fewer are left it names them all) and an **Update profile** button that opens their profile. It disappears the moment the last field is filled in. It is amber (something to do), not red like the overdue-jobs notice. Admins and the Director never see it.
- **Every field in the profile is required.** For a member that means: full name, username, contact number, gender, date of birth, national ID number, KRA PIN, SHA number, **profile picture**, and the four bank details (bank name, account number, **account name, branch**: both were "optional" before). Two things are not on the list on purpose: **Title** (only admins show one) and the **employee number** (the admin gives it and a member cannot change it). A field that holds only spaces counts as empty.
- **A member whose profile is not complete cannot file a job.** They can open the form and fill it in as before, but pressing **File job card** files nothing. The form stays open with everything they typed, and shows, above the buttons: **"Please update your profile to file this job."** with "Your profile is not complete. Still missing: … Everything you typed here is kept." and an **Update my profile** button. The profile opens on top of the job form; when it is saved and closed, the member is back at the same form, the message is gone, and **File job card** works. This is the same sentence you asked for, with a full stop; to change it, change `PROFILE_REQUIRED_MESSAGE` in `src/lib/profileComplete.js` **and** the same words in the migration (`raise exception`), then run `npm test`: a test fails if the two differ. Other wordings that would also work: "Your profile is incomplete. Please update your profile before filing a job." or "You can't file a job yet: your profile is incomplete. Update your profile, then try again."
- **The database enforces it too**, not only the screen. A job filed from an out-of-date copy of the app (a phone that has not reloaded), or by anything else that talks to the database, is refused with the same sentence. If that ever happens to a member whose screen thought the profile was complete (for example an admin cleared one of their fields), the app reads their profile again, the banner appears, and the form shows the message with what they typed still in it.
- **Who is not held back.** Admins and the Director (they have no banner and can file jobs as before); an **admin can still assign a job to a member whose profile is not complete**, and that member can still open it, edit it, complete it and delete it: only **filing a new job** is stopped. A customer recorded by an incomplete member is still recorded (and the commission counted); if a desired service date was given, the automatic follow-up job is a job filed for the member, so it is not created, and the message says so ("The follow-up job was not scheduled because your profile is not complete. Update your profile, then file the job yourself.").
- **The profile form, for a member editing their own.** A short note says all fields are required except Title; whatever is empty when it opens is marked **Required** straight away (the picture says **Add a profile picture.**); **Gender** starts at **Select**; "(optional)" is gone from account name and branch; pressing **Save changes** with something still empty saves nothing, says **"Some fields need attention. Fill in or correct the ones marked, then save."** and scrolls to the first one. The profile picture is saved the moment it is chosen (as before), so its note goes away by itself. An admin editing a member's profile is not held to any of this. *(Removing a picture is still possible; the member is then incomplete again and the banner says so.)*
- **Two small fixes that this needed.** The profile window used to sit inside the page header and would have opened *underneath* the job form; it now opens above it (and still below the green and red notices). And if saving a profile failed (for example the username was already taken) the window used to close and lose everything typed: it now stays open so the member can correct it and save again. The same goes for an admin editing a member.
- **If the bank details cannot be read** (a poor connection at the moment of opening the app), the bank fields are left out of the banner instead of being shown as empty, so nobody is told wrongly to fill in what they already filled in. The database still decides when a job is filed.
- **To require one more thing, or one thing less:** change the list `REQUIRED_PROFILE_FIELDS` in `src/lib/profileComplete.js` and the matching list in `profile_missing_fields()` in the migration (same keys, same order), then run `npm test`: the test compares the two lists and fails if they differ. A change to the database half is made by running the new version of that function in the SQL editor.
- **Not changed, on purpose.** Nobody's existing profile or job is touched. Editing, completing or deleting an existing job is never blocked. (The "profile incomplete" mark in the admin's staff list came with update 51.)

## Update 51

**To apply:** (1) run `supabase/update-51-migration.sql` in the Supabase SQL editor **before** you deploy (safe to run again). It is complete in itself, so it does not matter whether update 50 was run first: on top of update 50 it replaces the list, without it, it installs the check. (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 51. The migration changes nobody's profile and no job. Until it has run, the database still asks for the SHA number, so run it first. Do not run update 50's script again after this one (it still lists the SHA number); if it was run by mistake, run update 51's script again and the rules are right again.

- **The SHA number is optional.** A member no longer needs it to file a job: **12 fields** are required now (full name, username, contact number, gender, date of birth, national ID number, KRA PIN, profile picture, and the four bank details). In the profile form the field reads **SHA number (optional)** and the note says "All fields are required, except Title and SHA number. Your employee number is given to you by the admin." Whatever is typed in it is still saved and shown on the member's page. The banner, the job form's message, the profile form and the database all use the new list, so a member who was held back only by an empty SHA number can file again as soon as the migration has run. (For an admin editing a member the field is unchanged: an admin is not held to the rule.)
- **The banner says "until your profile is complete".** It used to say "until every field in your profile is filled in", which is no longer true now that two things (Title and the SHA number) may stay empty. The "Still missing: …" list after it is exactly what is still needed; for a brand-new member it now reads "Gender, Date of birth, National ID number and 6 more."
- **A "Profile incomplete" badge in the admin's staff list.** Each member who has not finished gets an amber **Profile incomplete** badge by their name (hover on a computer to see what is missing; a screen reader hears "profile incomplete" with the name). Above the list, a notice says how many ("**3 members have not completed their profile.** They cannot file a job until they do. Open a member's page to see what is missing.") with **Show only these**, which cuts the list down to them (**Show everyone** brings the rest back; it lets go by itself once nobody is left). When everyone has finished, the list says **Every member has completed their profile.** Admins and the Director never get the badge, because they are not held to the rule.
- **A member's page says what is missing.** Opening a member who has not finished shows **Profile incomplete: "Amina cannot file a job until these are filled in: Gender, KRA PIN and Branch. Amina can do this from My profile."** (all of them, not a shortened list). An admin can fill in most of them under **Edit details**, but a profile picture can only be added by the member.
- **The staff list is read again when you open it.** Until now the Staff tab showed what had been loaded when the admin signed in, so a member who finished their profile an hour ago would still carry the badge. Now the staff and their bank details are read again each time the **Staff** tab is opened, and again when you come back to the app while that tab is showing (for example after switching to another app on a phone). To see the latest at any moment, open another tab and come back to Staff.
- **One rule everywhere.** The badge, the notice on the member's page, the member's own banner and the database all use the same list (`REQUIRED_PROFILE_FIELDS` in `src/lib/profileComplete.js`), so they cannot disagree about who is complete. If the bank details could not be read (a poor connection), the four bank fields are left out of the check and the staff list says so ("The bank details have not loaded, so only the rest of each profile was checked.") instead of marking everyone.
- **Not changed, on purpose.** The words "Please update your profile to file this job." and everything else from update 50: only filing a new job is held back, admins and the Director are not, an admin can still assign a job to a member who has not finished, and nobody's existing jobs or profile are touched. To make something required again (or optional), change the list in `src/lib/profileComplete.js` and the same list in `profile_missing_fields()` in the database (same keys, same order), then run `npm test`; the test compares the two.

## Update 52

*Update 53 changed three things in this update: "Other" now keeps Job details like New Installation and Site Survey (and a saved fault report is never erased when a job's type changes); the Director's 5:31 pm email now goes every day of the week, Sundays and public holidays included; and Custom mode is now the default colour mode. Read this section together with Update 53 below. Update 54 then removed Custom mode altogether (Light mode is the default again), so everything below about Custom mode describes what was delivered in updates 52 and 53, not what the app does now.*

**To apply:** (1) run `supabase/update-52-migration.sql` in the Supabase SQL editor **before** you deploy (safe to run again; apply the earlier updates first), (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 52. The migration adds two empty columns to the jobs table and one rule; it changes no job and nobody's profile. Until it has run, a job of the new kind cannot be saved (the two new boxes have nowhere to go), so run it first. (3) **Optional:** to have the Director emailed at 5:31 pm about late payments, follow `EMAIL-ALERT-SETUP.md` (about 15 minutes). Until you do, no email is sent and nothing else is affected.

- **A job card now says what the customer reported and how it was solved.** For every job type **except New Installation and Site Survey** (Network Troubleshooting, Router / Equipment Repair, Routine Maintenance, Fibre / Cable Repair and Equipment Upgrade; Update 52 also listed Other here, and Update 53 took it out again) the **Job details** box is gone, and two boxes take its place: **Reported fault** ("Briefly, what the customer reported.") and **How it was solved** ("What was done to fix it. If it is not fixed yet, say what has been done so far."). **Both are required.** Pressing **File job card** with one empty files nothing and says under the box: "Please describe the reported fault" or "Please describe how it was solved." A box that holds only spaces or line breaks counts as empty. **New Installation and Site Survey keep Job details** (and, since Update 53, so does Other), exactly as before, and it is required there as before. Choosing the job type switches the boxes at once; before a type is chosen none of them is shown.
- **What is kept when the type is changed.** Only the boxes that belong to the chosen type are saved. If a job's type is changed from a repair to a New Installation, Job details is asked for (Update 52 also cleared the fault report at that moment; since Update 53 a fault report that was written is never erased, see below); from a New Installation to a repair, the old Job details stay exactly as they were, shown in a grey card (**Job details (as first written)**) above the two new boxes, which must then be filled in. A job that an **admin handed over** keeps the admin's guidance: the member sees it in the card **Job details from your admin**, and writes the fault and how it was solved when they do the job.
- **Who is held to it.** Members, when they file a job and when they change one of the kinds above. **Admins and the Director are not**: the admin's form for handing a job over is unchanged (the guidance box, whatever the type) and never asks for a resolution. Backup and restore, and an admin's own changes, are not held to it either.
- **The database enforces it for a new job, not only the screen.** A new job of one of those types with either box empty, filed by a member from an out-of-date copy of the app or by anything else that talks to the database, is refused with **"Please describe the reported fault and how it was solved."** (the app then shows the same sentence above the buttons and keeps what was typed). Editing, completing or deleting a job a member already has is **never** blocked by it. To change the wording, change `FAULT_REPORT_MESSAGE` in `src/lib/faultReport.js` **and** the same words in the migration (`raise exception`), then run `npm test`: a test fails if the two differ. To change which job types keep Job details, change `JOB_TYPES_WITH_DETAILS` in the same file **and** the list in `job_fault_report_missing()` in the migration; the test compares them too.
- **Where you read it.** In the job's form when it is opened, and on the printed job card (**Reported fault** and **How it was solved** lines in place of Job Details; a job that has both old details and a fault report shows both). The Excel backup includes the two new columns and restores them.
- **Two cards are gone from the members' portal: Retrieved routers and Jobs I raised.** A member no longer sees them, and a member can no longer record a retrieved router from their dashboard. **Admins keep Retrieved Routers** (Stock tab → Retrieved Routers, where an admin can still record one, choosing who retrieved it). The jobs a member raised are still all in **All my jobs**.
- **A third colour mode: Custom mode (removed again in update 54).** The button at the top right (next to the log-out button) used to switch between light and dark. It now opens a small menu with three modes: **Light mode**, **Dark mode** and **Custom mode**. Custom mode is the look of the sign-in page's dark navy panel (the picture you sent): a deep navy background (`#16232E`) with the same two curves in the bottom-right corner (navy `#152940` and charcoal `#343339`) behind every page, white headings, soft grey text, and the app's blues and oranges brightened so they stay easy to read on navy. The sign-in page itself is drawn exactly as in your picture in Custom mode. The mode you choose is remembered on that browser and phone (each person picks their own) and is applied before the page appears, so it never flashes the wrong colours. (Update 52 started a browser that had not chosen in Dark mode if its device was set to dark, otherwise in Light mode; since Update 53 everyone starts in Custom mode until they choose, see below.) **Printing and PDFs are always light and plain** in every mode (previously Dark mode printed dark pages). The curves sit behind the content and never block a tap, and they are part of the screen only.
- **The 5:31 pm late-payment email to the Director.** Every **day at 5:31 pm Nairobi time** (Update 52 sent it Monday to Saturday only; since Update 53 it is every day of the week), one minute after the 5:30 pm closing hour, a Netlify scheduled function (`netlify/functions/late-payments-alert.mjs`) looks for payments that are still unpaid and, **only if there are some**, sends the Director one short email (through Resend, a free email service). Unpaid means the same as in the app: **transport** not yet marked paid (the Transport tab's "unpaid") and **expenses / purchases** that show **Mark as Paid** (a purchase with its receipt waiting for payment, an approved service not yet paid), over all days; money paid in advance, requests waiting for approval and rejected ones are not counted. Since Update 53 it runs on Sundays and public holidays too (Update 52 skipped them), and a passing failure is tried again (up to three times) without ever sending the email twice. The email, word for word:

  ```
  Subject: Late payments: KSh 4,700 unpaid after closing

  Hello Naibei,

  These payments are still unpaid after the 5:30 pm closing time:

  - Transport: KSh 1,200 (2 staff members)
  - Expenses / purchases: KSh 3,500 (1 request)

  Open Job Cards to pay: https://snsjobcard.netlify.app

  Swahili Net Solution
  ```

  It goes to the email address on the Director's account unless `ALERT_EMAIL_TO` says otherwise. **Setup, the three or four Netlify settings, how to test it with Netlify's "Run now" (the email is then marked [Test] if it is before 5:30 pm) and what each message in the function log means are in `EMAIL-ALERT-SETUP.md`.** Like the WhatsApp functions it needs the site deployed from GitHub (Part 3, Option A) and `SUPABASE_SERVICE_ROLE_KEY` in Netlify. **About "exactly 5:31":** Netlify reads schedules in UTC (`31 14 * * *` is 17:31 in Nairobi every day of the year, because Kenya has no daylight saving), starts the function in that minute and does not promise the exact second; the email then takes a few seconds to arrive. The first email may include older amounts that were paid in cash but never marked as paid in the app: mark them as paid once and they stop appearing.
- **Not changed, on purpose.** Nobody's existing job is touched (the two new columns are empty for every job that exists today, and the old Job details stay where they are). Customers, receipts, WhatsApp sending, leave and stock work as before. The Transport tab, the Expenses screen and the Director's approval steps are unchanged; the email only reads them.

## Update 53

**To apply:** (1) run `supabase/update-53-migration.sql` in the Supabase SQL editor **before** you deploy (safe to run again). It is complete in itself, so it does not matter whether update 52 was run first: on top of update 52 it only replaces the rule below, without it, it installs the whole of update 52's rule in its new form. (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 53. The migration changes no job and nobody's profile. Until it has run, the database would still ask a member for the two fault boxes on an "Other" job, which the new form no longer shows, so run it first. **Nothing changes in Netlify:** no new setting, and the email keeps the settings it has (Netlify reads the new schedule from the code when the site is deployed).

- **The Director's 5:31 pm email now goes every day of the week.** It used to skip Sundays and the public holidays the Director had added under Staff → Leave → Policy & holidays. It no longer skips anything: a technician can be called out on a Sunday or a holiday, so a payment can be late on any day. Those holidays now only count for leave, as their name says. Everything else about the email is as in update 52: it is sent **only when something is still unpaid** (nothing is sent when everything has been paid, on any day), the words are the same, the same email is never sent twice in one minute, a passing failure is tried again, and the first email may include older amounts that were paid in cash but never marked as paid. The schedule is now `31 14 * * *` (every day at 17:31 in Nairobi). `EMAIL-ALERT-SETUP.md` is updated to say so, and a test fails if the two places that hold the schedule disagree or if a rule about the day of the week or about holidays ever comes back.
- **"Other" keeps Job details, like New Installation and Site Survey.** Choose **Other** as the job type and the form shows the **Job details** box (required, as for the other two), and **not** the Reported fault and How it was solved boxes. Three job types now keep Job details: **New Installation, Site Survey and Other**. Network Troubleshooting, Router / Equipment Repair, Routine Maintenance, Fibre / Cable Repair and Equipment Upgrade still ask for the reported fault and how it was solved, both required, as in update 52. The database follows the screen: a member's new "Other" job is accepted with Job details alone, and the other five types are still refused when either box is empty. The list of types that keep Job details is `JOB_TYPES_WITH_DETAILS` in `src/lib/faultReport.js` **and** the same list in `job_fault_report_missing()` in the migration; `npm test` compares them, so they cannot drift apart. The admin's form for handing a job over is unchanged.
- **Nothing that was written is erased.** If an "Other" job was filed after update 52 with a reported fault and how it was solved, both stay on the job: they are shown on its printed card, and when the job is opened in the form they appear in a grey, read-only card (**Reported fault (as first written)** and **How it was solved (as first written)**) above Job details, and Job details is optional for that job, because the job already says what happened. The same holds when a job's type is changed from a repair to New Installation, Site Survey or Other: update 52 cleared the fault report at that moment, and update 53 never does; saving a job with a form that does not show the two boxes leaves them exactly as they are. (Job details written on an older job stay as before.)
- **Custom mode is the default (replaced in update 54: Custom mode is gone and Light mode is the default).** Everyone now starts in Custom mode (the navy look of the sign-in page's panel, with the two curves in the corner), on a phone or a computer, whatever the device is set to. Light mode and Dark mode are still in the menu at the top right and work as before. Two things you may notice:
  - **Only a mode someone chooses is remembered.** Update 52 saved the mode on **every** visit, chosen or not (a device set to dark was saved as Dark), so every browser that had opened the app already held a Light or Dark that nobody had picked, and changing the default alone would have changed nothing for them. The choice is therefore kept under a new name (`sns-theme-choice`) and is saved only when a mode is chosen from the menu; opening the app saves nothing. **So each browser starts in Custom mode once; whoever prefers Light or Dark mode chooses it again from the menu, and it is remembered from then on.**
  - **The sign-in page follows the same rule.** It has no menu, so it shows Custom mode unless that browser's person chose another mode after signing in. Printing and PDFs are still always light and plain.
  To change the default later, change `DEFAULT_THEME` in `src/lib/theme.js`, the `data-theme` on `<html>` in `index.html` and the fallback in the few lines under it; a test fails if they disagree.
- **Not changed, on purpose.** No job is touched. Customers, receipts, WhatsApp sending, leave and stock work as before, and so do the Excel backup and restore (the two fault columns are still in them). Editing, completing or deleting a job is still never blocked by the fault rule, which only stops a member's **new** job.

## Update 54

**To apply:** (1) run `supabase/update-54-migration.sql` in the Supabase SQL editor **before** you deploy (safe to run again; apply the earlier updates first). (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 54. The migration adds two new, empty tables (the AP hosts and the signed Codes of Conduct) and one column on leave requests (`no_notice`, false for every leave request that already exists), and it replaces the two database rules that let a member change or delete their own customers. It changes no job, no customer, no leave request and nobody's profile. Until it has run, the AP Hosts tab and the Code of Conduct both say "This needs update 54 in the database: run supabase/update-54-migration.sql first.", an absence cannot be recorded, and the database would still let a member change their own customers (the screens no longer offer it), so run it first. **Nothing changes in Netlify.**

- **AP Hosts (Customers → AP Hosts).** A new tab after **By staff member**. It lists the people who host one of our access points: **Full name, Contact, Location, AP name, Serial number** and when the host was added (hover to see who added it). **Only admins** can see it, add, change or remove a host: members never see the tab, and the database allows nobody else (a member who asks the database for the list gets nothing). **Add AP host** opens a form with the five boxes; **all five are required** (a box with only spaces counts as empty) and each says what is missing. The first box, **Is the host one of our customers?**, lets you choose one of our customers, or **Not a customer**: choosing a customer fills in their name, contact and location, and you can still change any of them. A host who is also a customer shows a **Customer** badge. The **Location** box suggests the usual places but takes any text. Each host has an **Edit** (pencil) and a **Delete** (bin; it asks "Remove this AP host?" first). The list has a search box that looks in all five boxes and in the name of the linked customer, and the newest host is at the top.
  - **A serial number can be on the list only once**, whatever the capital letters or the spaces round it ("sn-100" and " SN-100 " are the same). The form says "There is already an access point host with this serial number." and the database refuses it too, so two admins adding the same AP at the same moment cannot both succeed.
  - **A host keeps their own copy of the name, contact and location.** Changing the customer's record afterwards does not change the host. If the customer is deleted the host stays on the list and only the link (and the badge) goes.
- **A Code of Conduct tab in every profile.** Open **My profile** (top right) and choose the new **Code of Conduct** tab; it is there for everyone, members, admins and the Director. **Read and sign** opens the Code full screen as a page set like your own document: the logo and letterhead, the date (11th December 2026), sections 1 to 14 and the acknowledgement (15), the tagline and the footer line, in **Calibri**. A phone or computer without Calibri uses **Carlito**, a free font with exactly the same letter widths, so the lines break in the same places (it is part of the app, under the SIL Open Font Licence; the licence is in `public/fonts/Carlito-OFL.txt`). **The page is always white with dark writing**, in Light mode and in Dark mode, like paper. On a phone it is the same page, scaled to fit.
  - **Agree or Disagree.** At the bottom, under the acknowledgement, there are two boxes. Ticking **Agree** shows **Full Name, ID Number and Phone Number** (filled in from the person's profile where it has them, and every box can be changed) and their **Department** (taken from their profile, shown as ticked boxes). **Submit** first asks "Sign the Code of Conduct?" with the details written out, because a signed copy cannot be changed. The details are checked as you submit: a full name is at least two names (letters, spaces, hyphens, apostrophes and full stops), an ID number is 5 to 20 letters or digits, and a phone number looks like one ("0712 345 678", "+254 712 345 678"). Each box says what is wrong and the cursor goes to the first one.
  - **After submitting, it cannot be edited.** The Code is then shown with the lines filled in at the bottom like a signature: **Full Name:**, **ID Number:**, **Phone Number:**, **Department:** (the person's department ticked) and **Signed:** Electronically on the date and time (Kenya time). Opening it again from the tab (**View signed copy**) shows that page, with a **Print / Save as PDF** button that prints the Code alone. **Nobody signed in to the app can change or remove a signed copy, not even the Director**: there is no edit or delete rule, and a second lock in the database refuses it too. The name, ID number and phone number are saved exactly as typed (extra spaces tidied, capital letters left alone). **The database, not the browser, decides who signed, in which department and when**: a person can only sign for themselves, the department is read from their account and the time is the database's clock.
  - **Disagree.** Ticking Disagree shows a note ("You ticked Disagree, so nothing has been saved. Please speak to the Director or your supervisor about the Code of Conduct. When you are ready, come back and tick Agree.") and **saves nothing**: there is no record that someone disagreed. If you would rather have a record of it, tell me and it can be added.
  - **The notice.** A member who has not signed sees "**Please read and sign the Code of Conduct**" at the top of their dashboard, with a **Read and sign** button that opens the tab. It goes away the moment they have signed, and it comes back for everyone if a new version of the Code is added (see below). Admins and the Director are not nagged: they can read and sign it, nothing is asked of them.
  - **What you see as an admin.** In the staff list each member has a **Code signed** or **Code not signed** badge, and a line says "Code of Conduct: 3 of 5 members have signed." with **Show only those who have not signed**. Opening a member shows a **Code of Conduct** box with when they signed and **View signed copy** (and print it). A member sees only their own copy; an admin sees everyone's.
  - **A typing mistake in a signed copy** can only be corrected in the Supabase SQL editor (it is not signed in as a person, so it is not held by the lock). Find it with `select id, full_name, id_number, phone from public.code_of_conduct_acceptances order by accepted_at desc;` and correct it with, for example, `update public.code_of_conduct_acceptances set id_number = '12345678' where id = 7;`. The same checks still apply (a name of at least 3 characters, an ID number of 5 to 20, a phone number of at least 9 digits). Deleting a person's whole account removes their signed copy with it.
  - **Adding a new version of the Code later.** In `src/lib/codeOfConduct.js` copy the current entry, give it the new date as its `version` (for example `'2027-03-01'`), change the words, and add it to `CODE_VERSIONS` and to `CURRENT_CODE_VERSION`. **Keep the old entry**: every signed copy shows the words it was signed against, and the tab lists "Earlier versions you signed". Members who have not signed the new version are asked again; nothing in the database needs changing. `npm test` fingerprints the words of every version that was delivered, so editing one by accident (or on purpose) fails a test; when you add a version, add its fingerprint to `FINGERPRINTS` in `scripts/test-conduct.mjs` (the test tells you the value).
- **Custom mode is gone; Light mode is the default.** The menu at the top right now has two choices, **Light mode** and **Dark mode**. Everyone who has not chosen sees Light mode: on a phone or a computer, and **whatever the device's own setting is** (a phone set to dark still opens in Light mode until the person picks Dark). **Only a mode someone chooses is remembered**, under `sns-theme-choice`, and opening the app saves nothing. A browser that had chosen **Custom mode** in update 52 or 53 simply starts in Light mode again (the old choice is ignored and replaced as soon as they choose); a browser that had chosen Light or Dark keeps it. The sign-in page follows the same rule, and printing and PDFs are still always light and plain. To change the default later, change `DEFAULT_THEME` in `src/lib/theme.js`, the `data-theme` on `<html>` in `index.html` and the fallback in the few lines under it; a test fails if they disagree.
- **The Director can record an absence without notice (Staff → Leave → Absent without notice).** For days a member did not come to work and did not tell the office. The button is next to **Record leave** and **only the Director** sees it (the database refuses anyone else, whatever the screen shows). Choose **Who was absent**, **First day absent**, **Last day absent** (only today and days that have passed can be picked) and, if you like, **What happened**. Before you save, the screen says what will happen, for example "2 days will be taken from Amina's leave. Amina will have 14 days left this leave year.", or "... That is more than they have left: Amina will be 3 days over the allowance." The days are **taken from the person's leave days like approved leave** and show as **No notice** in the leave lists, as **Absent today** in the staff list and on their page, and the member sees the absence among their own leave.
  - **The rules**, the same on the screen and in the database: it is approved at once (it has already happened); **the days left and the monthly limit are not held against it** (the person is already away, so the balance can go below zero); but it must be real leave time: at least one **working day** (Sundays and the public holidays you listed never count, and Saturdays count only if the leave policy counts them), **inside one leave year**, with **no other leave, pending or approved, on those days**, for someone who **has leave days** (a 1-year contract; a person on a short-term contract or with no contract on file is refused with the reason). "Today" is Kenya's today.
  - **Like any leave request it cannot be edited afterwards.** If it was recorded by mistake the Director cancels it (**Cancel this absence**) and the days go back; it can then be recorded again. The person cannot cancel it themselves.
- **Members can see the customers they recorded, but cannot change or delete them.** On a member's dashboard **My customers** now only lets them look (the eye icon opens the customer's details); the Edit and Delete buttons are gone, and the page says "Only an admin can change or delete a customer, so ask an admin if something needs correcting." Recording a new customer, the counts and the commission figures work as before. **The database enforces it**, not only the screen: the two rules that let a member change or delete their own customers were replaced by rules for admins only. Admins change and delete customers exactly as before.
- **The Excel backup includes the new lists.** The backup file has an **AP Hosts** sheet (restored with the rest by Restore, with its link to the customer) and a **Code of Conduct** sheet (the signed copies, for safekeeping only: a restore never puts signed copies back, because they can only come from the person signing). The ID numbers in the Code of Conduct sheet follow the same rule as the other staff ID numbers: left out unless **Include staff personal details** is ticked. Leave requests now carry the no-notice flag in the backup.
- **Small things fixed while checking the screens in a real browser.** The signing screen can be used from the keyboard: the "Sign the Code of Conduct?" box opens on Cancel, Escape and Tab stay inside it, and after you sign (or the database says no) the cursor goes back into the reader so Escape still closes it. The "Code of Conduct signed." message now appears at the bottom while the reader is open, so it no longer covers the Print and Close buttons for three seconds. On a phone the three counts on **My customers** sit two to a row (three across a 375 px screen pushed the page sideways).
- **Decisions I took that you may want to change.** (1) *Disagree is not recorded.* (2) *Admins and the Director are not asked to sign*, but can. (3) *AP hosts are for admins only.* (4) *A signed copy is final for everyone signed in*, the Director included; only the SQL editor can correct a typing mistake. (5) *The department on a signed copy is the person's department at the moment they sign*; if they change department later the signed copy keeps the old one. (6) *An absence takes days from a person's leave even when none are left* (the balance goes below zero), as you asked for absences to be recorded against them. (7) *A person on a short-term contract has no leave days, so an absence cannot be recorded for them*; say if you want those recorded as a plain note instead.
- **Not changed, on purpose.** No job, customer or leave request that exists is touched. Customers can still be recorded by every member, and admins still see, change and delete every customer. Ordinary leave works exactly as before: requests, approvals, the days left and the monthly limit (the database test tries about 2,800 different leave operations by a member, another member, an admin, the Director, the SQL editor and a visitor on the update 53 database and again after this update, and requires the same answer to every one). WhatsApp sending, receipts, stock, expenses and the 5:31 pm email are untouched.
- **Tests.** `npm test` now also runs `scripts/test-ap-hosts.mjs` (the host rules, wording and database rules), `scripts/test-conduct.mjs` (the words of the Code as a fingerprint, the signature rules, who has signed, the fonts and the page), `scripts/test-absence.mjs` (the absence rules, the wording the screen and the database share) and `scripts/test-member-customers.mjs` (a member can look but not change), and `scripts/test-theme.mjs` was changed to match (two modes, Light by default). `update-54-migration.sql` was also run on a real PostgreSQL 16 database as an upgrade from update 53, as an upgrade from update 49, as a fresh install and on a project that does not hand new functions to the server key, with data in the tables, twice in a row and inside one rolled-back transaction, and every one of those ended with exactly the same rules.


## Update 55

**To apply:** (1) run `supabase/update-55-migration.sql` in the Supabase SQL editor **before** you deploy (safe to run again; apply the earlier updates first, update 54 included). (2) deploy the code. A fresh install needs only `job-card-rebuild.sql`, which now contains updates 40 to 55. The migration adds three new tables (the Disagree answers, the warning letters, and the counter that numbers the letters) and the functions behind them. It changes no job, customer, leave request, signed Code of Conduct or anybody's profile. Until it has run, ticking Disagree and the Warning letters screens say "This needs update 55 in the database: run supabase/update-55-migration.sql first.", so run it first. (3) **Only if you want the member to be emailed the letter** (the letter is in the portal with or without it): the email needs a **verified sending domain in Resend** and `ALERT_EMAIL_FROM` set to an address on it. `EMAIL-ALERT-SETUP.md` has a new section, "Update 55: emailing a warning letter to the member", with every step and what each error message means. There is a new Netlify function, `warning-letter-email`, deployed with the code; it needs no other new setting.

- **Disagree on the Code of Conduct is now recorded.** Before, ticking Disagree saved nothing. Now it shows an optional box, **What do you disagree with? (optional)** (up to 500 letters), and **Record that I disagree**, which asks "Record that you disagree?" before saving: the answer is kept with the person, their department and the date and time, and **it cannot be changed or removed by anybody signed in, the Director included** (no edit or delete rule, and a second lock refuses it). The person is not stuck: they can still tick **Agree** later and sign, and the record that they once disagreed stays. Someone who has already signed cannot record a disagreement afterwards.
  - **The member sees** "You recorded that you disagree on 21 December 2026. The Director can see this, and it cannot be changed or removed." (with their reason), a **Disagreed** badge on the Code of Conduct tab, and on the dashboard a notice "You recorded that you disagree with the Code of Conduct" with **Open the Code**, in place of "Please read and sign". It goes when they sign.
  - **The admin and the Director see** a red **Code disagreed** badge on the person in the staff list, the line "Code of Conduct: 3 of 5 members have signed. 1 has recorded that they disagree.", and in the person's page the date and the reason ("No reason was given." when they gave none). A member sees only their own answer.
  - The database, not the browser, decides who answered, in which department and when, as with a signature.
- **The Transport tab warns about unpaid transport, like Expenses does.** The **Transport** tab shows a red count (the number of trips still unpaid; hover for "12 unpaid trips: KSh 3,550 owed to 4 people") for as long as any transport is unpaid, on any day. Inside the tab a notice says, for example, "**KSh 3,550 of transport is still unpaid** / 12 trips owed to 4 staff, on 6 days. Open a day to mark it as paid.", with a button for each of those days (the oldest first; the first eight, then "and 3 more days") and **Go to the oldest unpaid day**. The tab used to show one day at a time, so money owed on an earlier day was easy to miss. A trip counts as unpaid when it has an amount above zero and no paid date: **the very same rule as the 5:31 pm email**, so the count, the notice, a day's "Unpaid" figure and the email always agree. Marking a day as paid updates the count at once, and the notice and the red count disappear when nothing is owed.
- **The page fills the screen.** The app no longer stops at a fixed width in the middle of a wide screen: the header and every tab use the whole width, with side margins that grow gently with the screen (from 1 rem on a phone to 3 rem on a very wide one), and everything adjusts when the window is resized or the phone is turned. Checked in a real browser at 320, 375, 414, 768, 1024, 1366, 1440, 1920 and 2560 px wide, on all eight admin tabs, and on the member's dashboard from 320 to 2560 px: the page is exactly as wide as the screen and never scrolls sideways. Printed job cards and PDFs are made as before.
- **Warning letters** (from the Word template you attached, `SNS_Warning_Letter_Template.docx`; every word of it was compared with the template by a test).
  - **Only the Director can issue one.** In **Staff**, open a member and use **Issue a warning letter** in the new **Warning letters** section. The database refuses everybody else, admins included, and refuses a letter to oneself. Other admins cannot even read the letters.
  - **The form follows the template, in its order.** **1. Which warning is this?** Option A (first written warning), Option B (second) or Option C (final); the next one up the ladder is already chosen, and an option that would not be above the member's standing is greyed out (so the same warning cannot be issued twice and nothing is issued after the third). **2. Nature of the concern:** poor attendance / lateness, poor performance or negligence, misconduct or breach of policy, or insubordination; each asks for its own details. **3. About the letter:** every blank of the template (the parts in square brackets in your Word file) as a box that says what goes in it, with a counter and the same limit the database enforces. The letter is drawn beside the form as it is typed, and **anything still to fill in shows as {curly braces}** until it is filled in; on a phone there is a **Preview** tab. A note says whether it **fits on one page**. **Issue the letter** first checks every box (each says what is missing and the cursor goes to the first), then asks "Issue this first written warning to Timothy Mwakazi?" before anything is saved. Closing a form that was filled in asks first, so a slip of a key does not lose a long letter.
  - **Gaps in the template, and what I decided.** The template's note says to keep the one level and the one paragraph that apply and delete the rest: the form does that, so only those print. Option A asks whether it follows **a verbal discussion** (and its date) or **our observations**; Option B needs the date of the first warning and Option C the dates of the earlier warnings, **filled in from the letters on file and editable** (a warning may have been given before the app); the **Previous warnings** row is "None" before the first and then the dates. "You did not [notify your supervisor / provide a satisfactory reason / provide supporting documentation]" is tick boxes (at least one). "[the explanation did not adequately address the concern / the concern is substantiated]" and "[refused / failed to follow]" are choices. The days to respond default to **7** (1 to 30). **Duration is 6 or 12 months**: 6 is offered for a first warning and 12 for a second and a final one, and either can be changed. The **review date** (today to two years ahead; it starts at 30 days) and **who reviews**, and the support offered (coaching, training, regular check-ins: at least one) are boxes; **expectation 1** is required, 2 and 3 are optional (3 needs 2) and only the filled ones print. **Delivered by email / by hand / by hand and email** is a choice (it starts as email). The person who signs is **Florian Musau, Managing Director, Swahili Net Solution** as in the template, and can be changed in the form. The job title and first name come from the member's profile (and can be changed for this letter); the employee number appears only when the member has one. The **Employee acknowledgement of receipt** and the "declines to sign" witness lines are left for the member and the witness to write on a printed copy, as in the template. The reference is **SNS/HR/WL/2026/001**, numbered by the database (one counter for each year, so no two letters ever share a number, and a letter that fails to save does not use one up); the date of the letter is Kenya's today, written by the database.
  - **One A4 page, on the Swahili Net letterhead, with the watermark.** The page has the logo, the address line (Ukunda Diani, Kwale County, Kenya | 0119 995 491 | swahilinet25@gmail.com) and its rule at the top, the watermark in the middle behind the words, and the eight numbered sections of the template with the Details table, the sign-off and the acknowledgement panel. **It never runs to a second page**: the text size is chosen to fit (never above 10 pt), the sign-off and the acknowledgement panel sit side by side to save room, and the form **will not issue** a letter that would need text smaller than 8 pt, saying "Too long for one page at a readable size. Shorten the longest entries." Every box has a limit chosen so that even a letter with every box at its longest still fits one page (a test makes the worst letter of each kind and checks it; such a letter would be in small print, which is why the form asks for it to be shortened). The same page is what is shown on screen, downloaded as a PDF, printed, and attached to the email, so they can never differ.
  - **The member is told, can read it, and it stays in their profile.** The moment the letter is issued, the member sees "**You have a warning letter from the Director**" at the top of their dashboard (with **Open the letter**) and a count on the **Warning letters** tab of **My profile** until they have opened it; the database remembers when they first opened it, and the Director sees "Opened by Timothy on 21 Dec 2026, 05:12 PM" or "Not opened by the member yet". The letter opens as a window with **Download PDF** and **Print**, and **Read the letter as text** for a screen reader. It stays in **My profile → Warning letters** for good, newest first, marked **In force until 20 June 2027**, **Ended 20 June 2027** or **Withdrawn**. The notice also reaches a member who already has the app open, without reloading (the migration switches Realtime on for the letters table).
  - **The member cannot edit or delete it, and nor can anyone else.** There is no edit or delete button anywhere, no rule that allows it, a second lock in the database that refuses it for everybody signed in (the Director too), and no privilege on the table to do it. A letter is only ever added to in two ways: the member opening it, and the Director **withdrawing** it. **Withdraw** (on the member's page) asks for a reason (5 to 300 letters); the letter stays in the profile, marked Withdrawn, with the reason, and **stops counting as a warning**; the member can still read it. A letter issued by mistake is withdrawn, never erased.
  - **The email.** When the letter is issued, the member is emailed the one-page PDF (subject "Second written warning: SNS/HR/WL/2026/007 (private and confidential)"; a short message with the letter attached; a reply goes to the Director). If the email cannot be sent (see step 3 above) **the letter is still issued** and the member still gets the notice in the portal; the Director is told on the spot, and the member's page says "The email was not sent: ..." with the reason and a **Send the email again** button; once it has gone, the page says "Emailed to ... on ...". A passing failure is tried again by itself, and the same email is never delivered twice for one try. Only the Director can send, from the screen or by calling the function directly.
  - **The status: green, yellow, yellow, red.** Every member has a standing: **Good standing** (green) when no warning is in force, **1st warning letter** (yellow), **2nd warning letter** (yellow), **3rd warning letter – Dismissal** (red). It shows beside each person in the staff list and at the top of their page (to the Director), and as **Your standing** on the member's own Warning letters tab. A summary line says how many members have a warning in force. **A warning counts for the months written in its Section 7 (6 or 12), counted from the date of the letter** (a letter dated 21 December 2026 for 6 months counts through 20 June 2027), and then the person is back to green by itself while the letter stays on file, marked Ended. The standing is the **highest warning in force**, so a withdrawn letter never counts and an older, higher warning that has ended no longer does. After a 3rd warning is in force the page says that no further letter can be issued. **"Dismissal" is the label the status carries, as you asked: the app does not remove anyone's account or access** (the Director acts on it).
  - **The database checks the words too**, not only the form: only the boxes that belong to that kind of letter, no empty or oversized box, only characters the printed letter can show (a name in a profile with a character the letter cannot draw is printed with a "?" in its place), dates that make sense (what happened cannot be in the future), so a letter always fits its page whatever sends it. Deleting a person's account keeps their letters (the name, department and employee number on the letter remain), because a disciplinary record may be needed after someone leaves.
- **Small things fixed while checking the screens in a real browser.** The status chips and the small grey text of the new screens read at 4.5:1 or better in Light and in Dark mode (the first version of some hints was too faint in Dark mode). The two letter windows can be used from the keyboard: the cursor moves in and stays in (Tab and Shift+Tab), Escape steps back one step at a time, and the cursor goes back to the button that opened the window. The close buttons are a thumb tall on a phone, and nothing scrolls sideways on a 320 px screen. In the Code of Conduct window, the keyboard cursor used to fall out of the window after a member recorded that they disagree (so Escape and Tab did nothing); it now returns to the **Close** button, as it does after signing.
- **Decisions I took that you may want to change.** (1) *The status chips are for the Director*: other admins and other members do not see anybody's standing but their own, and the Director's own row has none (nobody issues a letter to the Director). (2) *Each warning counts for its own 6 or 12 months*, as Section 7 of the letter says, and the standing goes back to green after that; the letter stays in the profile. (3) *"Dismissal" is a label only.* (4) *A letter is withdrawn, never deleted*, with a reason, so there is always a record. (5) *Disagree's reason is optional.* (6) *The email goes to the address the member signed up with*; the member's profile form does not edit it, and a profile without one cannot be emailed (the page says so). (7) *The person who signs defaults to Florian Musau, Managing Director*, as in the template, and can be changed for a letter. (8) *To make every letter fit one page* the letter is set in one size from 8 to 10 pt (smaller than a typed Word letter, because everything is on one page including the acknowledgement), and the sign-off and the acknowledgement sit side by side.
- **Not changed, on purpose.** No job, customer, leave request, receipt, stock record, expense or signed Code of Conduct is touched; WhatsApp sending and the 5:31 pm email work as before (the unpaid-transport rule is now shared with the screen, not changed). **The Excel backup now carries the two new records, for safekeeping only.** It has a **Code Disagreements** sheet (who recorded that they disagree, when, and the reason) and a **Warning Letters** sheet (every column of each letter record, with the filled-in words of the letter kept in one text column), and the first sheet of the file lists both. A restore never puts either back: each answer can only be recorded by the member it belongs to, and each letter can only be issued by the Director on the day. Only the Director can read every letter (a member reads only their own), so the Warning Letters sheet is empty in a file made by another admin unless that admin was given a letter; a file made by the Director holds disciplinary records, so keep it as safe as the file with staff personal details. A letter cannot be written in Swahili or edited after it is issued; the template is in English, as is the Code of Conduct.
- **Tests.** `npm test` now also runs `scripts/test-disagree.mjs` (24 checks), `scripts/test-transport-notice.mjs` (12), `scripts/test-warning-letter.mjs` (61: the words of every part of the letter against the template, the form's rules, the layout of every kind of letter and of the longest possible one on one page, the PDF, the colours, the keyboard wiring) and `scripts/test-letter-email.mjs` (32: the email function with a pretend Resend and database, including who may call it, the attachment being byte for byte the letter, and every failure message); `scripts/test-dataio.mjs` (the two new backup sheets: in the file, never restored), `scripts/test-conduct.mjs`, `scripts/test-theme.mjs`, `scripts/test-functions.mjs` (now four functions), `scripts/test-profile.mjs` and `scripts/test-fault-report.mjs` were changed to match. `update-55-migration.sql` was also run on a real PostgreSQL 16 database (297 checks) as an upgrade from update 54, as a fresh install from the full script, twice in a row, inside one rolled-back transaction, and on a project that hands every new table and function to every role by default, and every route ended with exactly the same tables, columns, rules, functions and privileges. The same tests compare the screen's rules with the database's: over 4,000 different letters' contents, every day of 2027 and 2028 and the end of every month for ten years (the last day a warning counts), and 300 random timelines of letters (which warning is in force on each day); and the screens were run in a real browser as the Director, as an admin who is not the Director and as members, on a computer and on 320, 375 and 414 px phones, with a member trying every way to read, change or remove somebody else's letter over the network.
