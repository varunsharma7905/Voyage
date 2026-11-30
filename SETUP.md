# Voyage setup: Supabase + GitHub + Cloudflare Pages

About 15 minutes, one time.

## 1. Create the database
1. Go to supabase.com and sign in with GitHub. Click **New project**.
2. Name it `voyage`, set a database password (save it somewhere), and choose the **Mumbai (ap-south-1)** region. Wait for it to finish.

## 2. Create the tables
1. Open **SQL Editor → New query**.
2. Paste the whole of `supabase/schema.sql` and click **Run**. It should say "Success".

## 3. Turn off public sign-ups and create your login
1. **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up". (Only people you add can log in.)
2. **Authentication → Users → Add user → Create new user**: enter your email and a password, and tick **Auto Confirm User**.

## 4. Import your current progress (one time)
1. Open `supabase/seed.sql`, change `you@example.com` on the line marked `CHANGE THIS` to the email from step 3.
2. Paste the whole file into a new SQL Editor query and **Run**.
   It loads your 4 subjects, 63 chapters (with the ones already done), 10 vocab words and your dates.
   It is a snapshot of your Google Sheet from 18 Nov. Do not run it twice (it refuses if you already have data).

## 5. Connect the app
1. **Project Settings → API**: copy the **Project URL** and the **anon public** key.
2. Paste them into `config.js`:
   ```js
   window.KVS_CONFIG = { SUPABASE_URL: "https://xxxx.supabase.co", SUPABASE_ANON_KEY: "eyJ..." };
   ```
   Both are safe in a public repo. Every table is locked to its owner by row-level security.

## 6. Publish
Replace the files in your GitHub repo with these, commit and push. Cloudflare Pages redeploys on its own in about a minute. Open the site and sign in with the email and password from step 3.

## Job-hunt upgrade (Companies pipeline, People, Apply kit)
Note: `supabase/kiran_prefs.sql` is referenced below but was not in the files I received; if you still have your copy, keep it. Do these in order, so the live app never breaks:
1. **Supabase → SQL Editor → New query**: paste all of `supabase/jobs_upgrade.sql` and **Run**. It only adds columns and one table (`contacts`), and it is safe to run twice. The app you already have keeps working after it.
2. Push the new app files to GitHub. Cloudflare redeploys in about a minute.
3. **Kiran (Apply off for now):** edit the email on the line marked `CHANGE THIS` in `supabase/kiran_prefs.sql` and run it once. He can switch Apply on himself later in Companies → the sliders icon.
4. Open Companies → the sliders icon and write one line about yourself. It is used in your emails and LinkedIn notes.

Each person's job-hunt settings (roles, location, Apply switch, weekly goals) are stored separately, so Kiran's and yours never mix.

## Together: chat, posts and Google Meet (new)
1. **Supabase → SQL Editor → New query**: paste all of `supabase/together.sql` and **Run**. Safe to run twice. Make sure Kiran's login already exists (Authentication → Users), so the two of you can find each other.
2. Push the new files to GitHub and wait for Cloudflare to redeploy. The new **Together** tab appears in the menu.
3. What it does:
   - **Chat** is private to the two of you. Sent ✓, seen ✓✓ (blue). Tap a message to copy it, delete it for yourself, or delete it for everyone (your own). The sliders icon sets **auto-delete** (24 hours, 7, 30, 90 days, or any number of days, the same for both of you) and **clear chat** (only your side).
   - **Posts** are shared notes and goals ("10 chapters by 15 Dec"). Either of you can move a goal's progress forward; only the author can edit or delete.
   - **Meet**: Start now opens Google Meet; come back, paste the link and the other person gets a Join button (in Meet and in the chat). Or paste a link or code to join one. Google does not allow a web page to create a Meet link by itself, so the paste step is needed.
4. Updates arrive by itself (every few seconds in the open chat). There are no phone push notifications; the Together tab shows a badge instead.

## Keep Supabase awake (new)
1. SQL Editor: run `supabase/keepalive.sql` once.
2. The workflow `.github/workflows/keep-supabase-awake.yml` then pings your database every Monday and Thursday. Check it once: GitHub repo → **Actions → Keep Supabase awake → Run workflow**; it should go green.
3. GitHub switches off scheduled workflows after 60 days with no commits in a public repo. If you stop pushing for two months, run it by hand once. Using the app also counts as activity.
4. A project that has already paused is not woken by this: click **Restore** in the Supabase dashboard first.

## Security files (new)
- `.gitignore` keeps keys, `.env` files and similar out of GitHub.
- `_headers` adds a strict Content-Security-Policy and browser protections on Cloudflare Pages. It names your Supabase address; update it if the project URL changes.
- `_redirects` stops the SQL and setup files being served on the website. `robots.txt` asks search engines not to index.
- `seed.sql` used to contain a real email address. It is now a placeholder, but older commits in GitHub history still show it. If the repo is public, consider making it private (Settings → Danger zone); Cloudflare Pages works fine with private repos.
- Never paste the `service_role` key into any file.

## Adding Kiran later
Authentication → Users → Add user (auto-confirm). He signs in with his own email and gets a separate, empty space. Nobody else can see your data.

## Good to know
- Supabase free projects pause after about a week of no use. Opening the Supabase dashboard and clicking **Restore** wakes it, and nothing is lost.
- The Google Sheet is no longer used by the app. Its Statistics block will not update any more.
- Leave `config.js` values empty to run the app in demo mode with sample data.
