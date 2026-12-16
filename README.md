# Voyage

A quiet personal tracker for MBA CET prep: study progress, mocks, vocabulary (flashcards), companies and jobs, a bucket list, and a shared space (chat, posts, Google Meet links) with a friend.

Plain HTML, CSS and JavaScript with no build step. Data lives in Supabase (Postgres, with row-level security). Hosted on Cloudflare Pages.

**Setup:** see [SETUP.md](SETUP.md).

**Motion:** all animation lives in `js/fx.js` and the last section of `styles.css`. It switches itself off for anyone who has asked their device for reduced motion. The faint drifting glow behind the page is the `body::before` rule at the top of that section; delete it if you want a flat background.

## Security in one minute
- `config.js` holds the Supabase **anon** key. It is public by design and only works for people who are signed in; every table is locked by row-level security. Never put the `service_role` key anywhere in this repo.
- Sign-ups are switched off in Supabase, so only people you add can log in.
- `_headers` sets a strict Content-Security-Policy and other browser protections on Cloudflare Pages.
- Chat is private to the two people in it. Posts and meetings are shared between everyone who has a login.
- `.github/workflows/keep-supabase-awake.yml` stops the free Supabase project from pausing.

**Glass and the welcome screen:** the glass tokens (`--glass-bg`, `--glass-brd`, `--field`, ...) sit at the top of the "Glass" section in `styles.css`; change them and every surface follows. The signed-out hero is `js/welcome.js` plus the "Welcome" section of the same file. It is plain JS and CSS on purpose: the site has no build step and its content-security policy only allows local fonts and images.
