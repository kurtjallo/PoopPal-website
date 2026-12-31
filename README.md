# PoopPal website

The website of [PoopPal](https://github.com/kurtjallo/PoopPal). It is made with [Astro](https://astro.build), which turns the files here into ready-made pages for Cloudflare Pages. You need Node.js 24. With fnm, run `fnm use` in this folder. Then run `npm ci` once to install the tools.

```sh
npm run dev      # Shows the site at http://localhost:8788, and updates it while you edit
npm run build    # Writes the finished site to dist/
npm test         # Checks the site, and compares it with the app
npm run check    # Finds mistakes in the TypeScript
npm run smoke    # Tries the web app of a real website. See "Publish"
```

## The web app

The web app at `/app/` does the same as the iPhone app, for people who want to try it before it is in the App Store. The iPhone app is the specification: change it there first.

Two things are different on purpose. The web app has no symptoms, no health messages, and no questions about a color. It is only a log. And if there is a way to sign in, everyone must sign up before the app opens. Accounts are for adults, so nobody under 18 can use the web app then. Logs with symptoms from the iPhone app or from an older version still open, and an edit keeps the symptoms.

| Path | Purpose |
|---|---|
| `src/app/model`, `log`, `friends`, `account` | The rules and the data, without anything from a page. Node can run them |
| `src/app/storage` | The log in the browser (IndexedDB), and a few settings |
| `src/app/screens`, `ui` | The screens, with [Preact](https://preactjs.com) |
| `src/headers.ts` | The security headers of `/app/`. It may contact only the Supabase address |
| `src/worker.js`, `src/offline.ts`, `src/app/offline.ts` | Opening without a connection. See below |
| `tests/app/parity` | The iPhone app's own answers, and the test that compares them |

The log is in the browser. With an account, a copy is on the same server as the iPhone app. The web app has no Sign in with Apple and no notifications.

### Turn on accounts

Without a way to sign in, the web app has no accounts, backup, or friends, and it contacts no server. `settings.txt` explains the values. Do these steps on the Supabase project of the iPhone app first, with [its server guide](https://github.com/kurtjallo/PoopPal/blob/main/supabase/README.md):

- **Email and password:** set up the emails with codes (SMTP) and the check for robots (Cloudflare Turnstile) in Supabase. Put the site key of Turnstile in `TURNSTILE_SITE_KEY`, and write `EMAIL_SIGN_IN = on`. The build refuses one without the other.
- **Google:** in the Google Cloud console, create a client of the type **Web application**. Under **Authorized redirect URIs**, add `https://<domain>/app/`. Add its ID to the client IDs of the Google provider in Supabase, and put it in `GOOGLE_WEB_CLIENT_ID`.

Also deploy the two server functions from the `main` branch of the app, because older ones do not answer a browser.

### Without a connection

After one visit, the web app opens without a connection, and the log works for everyone who is signed in. Accounts and friends say that there is no connection. The build writes a small script, `/app/sw.js` (a service worker). The browser keeps it, and it answers for the pages in `/app/` with the files of one build: the page, the scripts, the styles, the fonts, the pictures, and the manifest. It leaves everything else alone, also our server, Google, and Cloudflare, and it stores nothing about a person. The security policy names this one script on the `DOMAIN` from `settings.txt`, so the address `<project>.pages.dev` has no offline version.

A new release arrives like this:

1. The browser asks for `/app/sw.js` when someone opens the app, comes back to it, or gets a connection again, and once an hour. The file names every file of the build with its checksum.
2. The browser downloads all files of the new build. If one is missing or wrong, it keeps the old build and tries again later. So nobody gets a mix.
3. The new build takes over, and the old one is deleted. The next time someone opens the app, it is the new one.
4. A page that is open loads itself again, but only while the person looks at something else or has touched nothing for five minutes. An open log, or anything else in a dialog, waits until it is closed.

**If a release is broken,** fix it and publish again. People get the new release in the same way, even if the app itself does not start.

**If the worker itself is the problem,** write `WORKS_OFFLINE = off` in `settings.txt`, and publish. The next time someone opens the app, the browser removes the worker and its files, and the app comes from the website again. The log stays. Leave it off for a few weeks, because the file must be there for people who come back later. Never delete `/app/sw.js` from the website: without an answer, browsers keep the old one.

### Test the web app

`npm test` compares the rules, words, and colors with the iPhone app, and tests storage, accounts, and friends with a fake server. For the screens in Chromium and WebKit:

```sh
npx playwright install chromium webkit   # Once
npm run test:browser
```

`tests/app/random.test.mjs` uses two browsers with two tabs each at random, with lost answers and closed tabs, and compares the log after every 25 steps. `npm test` runs a few fixed seeds. For a long run: `SEEDS=100-499 STEPS=300 node --test tests/app/random.test.mjs`.

`tests/app/browser/slowServer.spec.ts` and `offline.spec.ts` use a small server in memory (`tests/app/smallServer.mjs`), so they also run on GitHub. The other tests with accounts and friends need a complete Supabase on your computer, with Docker and [Deno](https://deno.com). Start it in another window, and wait until it says that it is ready. Without it, those tests are skipped.

```sh
tests/app/stack.sh <folder of the PoopPal repository>
```

If the iPhone app changes a rule, a word, or a color, ask it for new answers. This needs a Mac with Xcode. Then `npm test` shows what the web app must change:

```sh
tests/app/parity/generate.sh <folder of the PoopPal repository>
```

## Add a page

Make a text file in `src/content/guides/`. For example, `my-page.md` becomes `/guides/my-page/`:

```markdown
---
title: My page
description: One sentence for search engines.
order: 4
---
Write the text here. **This is bold.**

## A smaller title

1. First step
2. Second step
```

The page gets the design, a place in the list at `/guides/`, and a place in the site map by itself. Use `{{APP_NAME}}` for the name of the app. In quotes from the app, use its exact words.

## Files

| Path | Purpose |
|---|---|
| `src/content/guides/` | The guides, one text file for each page |
| `src/pages/` | The other pages: home, support, privacy, invite, and "not found" |
| `src/app/` | The web app. See above |
| `src/layouts/Page.astro` | The header, the footer, and everything that all pages share |
| `public/` | The styles, pictures, font, and security headers |
| `settings.txt` | Every value that only the owner knows, such as the app name and the domain |
| `publish.sh` | Builds, runs every check, asks you, and puts the site online on Cloudflare |
| `vercel.ts` | Prepares the finished site for Vercel |
| `check.ts` | Compares a running site with `dist/`: pages, links, and headers |
| `smoke.ts` | Tries the web app of a real website in two browsers, up to the page to sign up |

`/i/` opens when someone taps an invite link and does not have the app. It offers the web app and the iPhone app. `/.well-known/apple-app-site-association` tells iPhones that the app opens `/i/` links, and that the app can save and fill in the password for this site. It is there only if `APPLE_TEAM_ID` has a value.

## Publish

The site is on Vercel now, at the free address in `settings.txt` (`HOST = Vercel`). `publish.sh` and the steps for Cloudflare below do not change it. To publish on Vercel:

```sh
npm run build && npm test && node vercel.ts
npx vercel deploy .vercel-site --prod --project <PAGES_PROJECT>
node check.ts https://<domain>
npm run smoke -- https://<domain>
```

`vercel.ts` turns the security headers into the form that Vercel reads. `check.ts` compares them with the real site.

### On Cloudflare

1. Fill in `settings.txt`. Notes in the file explain each value.
2. Run `npm run build`. It lists each missing or wrong value. Repeat until it says that the site is built.
3. **Get the privacy policy reviewed by a lawyer.** Nobody has reviewed it yet. The note at the top of `src/pages/privacy.astro` lists what to ask. The note is not on the website.
4. In the Supabase dashboard, go to **Authentication > Audit Logs** and turn off **Write audit logs to the database**. While it is on, the database keeps each login with the person's email address. [The server guide](https://github.com/kurtjallo/PoopPal/blob/main/supabase/README.md) explains how to check it.
5. One time only, connect Cloudflare and create the project:

	```sh
	npx wrangler login
	npx wrangler pages project create <PAGES_PROJECT> --production-branch main
	```

6. Run `./publish.sh`. It works on a private copy, so later edits cannot change what goes online. It shows the target, and it uploads only after you type the domain.
7. The first time, the last check fails, because the domain is not connected yet. In the Cloudflare dashboard, open the Pages project and add the domain under **Custom domains**. Keep Web Analytics off. If the domain is on Cloudflare, also turn off **Email Address Obfuscation**, because it changes the pages.
8. When the domain is active, run `npm run build && node check.ts https://<domain>`.
9. Try the web app. This needs `npx playwright install chromium webkit` once. It checks that the app opens, saves a log, and works without a connection, and that the server answers. It creates no account, and it saves nothing on the server.

	```sh
	npm run smoke -- https://<domain>
	```

10. For the iPhone app, add `INVITE_DOMAIN = <domain>` to `Config/Local.xcconfig`, and build the app again. On a real iPhone, tap an invite link in Messages, once with the app installed and once without it.

If `DOMAIN` is `<PAGES_PROJECT>.pages.dev`, skip steps 7 and 8, because that address needs no setup.

For every later change, run `./publish.sh` and the smoke check again. Apple can take a day to notice a change in its link file.

### Add the App Store link

App Store review needs a live privacy policy and support page, so the site goes live first and says that the app is coming soon. When people can download it, fill in `APP_STORE_LINK` and publish again.

## If something goes wrong

Do the first step that stops the harm, and look for the cause after that. Write down what you did and when.

| What happened | What to do first |
|---|---|
| A release is broken | In Vercel, open the project, and tap **Instant Rollback**. After that, a new release goes online only when you promote it: `npx vercel promote <address of the deployment>`. On Cloudflare, open the Pages project > **Deployments**, and roll back to the one before. If the app stays broken for people who used it before, check out the last good commit, set `WORKS_OFFLINE = off` there, and publish that. Publishing uses the files on your computer, and not the release that you rolled back to |
| The site itself may be harmful, for example after someone got into your Vercel, Cloudflare, or GitHub account | Change the passwords, and end all sessions there. Take the site offline: in Vercel, open **Settings > General**, and tap **Pause Project**. On Cloudflare, delete the whole Pages project, because without the domain it is still at `<PAGES_PROJECT>.pages.dev`. Browsers that opened the app before can still open their copy. It goes away only when you publish a version that you trust, so do that soon. In Vercel, resume the project first |
| Someone may read data that is not theirs | In Supabase, open **Project Settings > General**, and pause the project. If your plan has no pause, turn off the **Data API** under **Settings** instead. Nobody can then read a log on the server or back up. Logs stay in each browser and on each phone |
| Logins may be stolen | In the Supabase SQL editor, run `delete from auth.sessions;`. Everyone must sign in again. An access token that is already out there works for up to 1 hour more, unless you also rotate the key under **JWT Keys** and revoke the old one |
| False sign-ups | In Supabase, open **Authentication**, and turn off new sign-ups. People who have an account can still sign in |
| The secret key got out | In Supabase, open **Settings > API Keys**, make a new secret key, and delete the old one. The publishable key may be public |

Before you change anything, save the logs: Supabase shows them under **Logs**, and deletes them after a short time. If someone saw data of other people, the law can ask you to tell them and an authority within days, because this is health data. Ask a lawyer on the same day.

## Change things

- **The name:** change `APP_NAME` in `settings.txt`. The bundle ID and the link type `com.kurtjallo.pooppal` stay the same.
- **The pictures:** replace these files in `public/`, and keep the same names. If a new picture has another shape, change its `width` and `height` in the page.
	- `logo.svg` is next to the name on every page. `favicon.svg`, `favicon.ico`, and `apple-touch-icon.png` are the icons.
	- `pictures/*.webp` are the capybaras. The home page uses all of them except `oops.webp`, which is on the 404 page, and `waiting.webp`, `cozy.webp`, and `google.webp`, which only the web app uses. The web app uses the others too. `friends.webp` is also on the invite page, `privacy.webp` on the privacy policy, and `hello.webp` on the support page.
	- `pictures/tiles-*.svg` are the bathroom walls. Their colors match `--sky`, `--mint`, and `--purple` in `style.css`.
	- `link-preview.jpg` appears when someone shares a link. **It has the app name in it,** so replace it if the name changes.
- **The look:** `public/style.css` starts with the colors, which come from the app. The capybara stays away from a red or black poop.
- **The demo on the home page:** it uses radio buttons and CSS, without a script. It saves and sends nothing. If the app gets a new shape, size, or color, a test tells you to add it here too.
- **The font:** all text uses Baloo 2: extra bold for titles, and lighter for everything else. `public/fonts/` has its Latin letters in one file with every weight from 400 to 800, and its license.
- **The privacy policy:** compare it with the code each time the app or the server stores something new. Update `LAST_UPDATED`.

Some tests compare the site with the app. They run only if this folder is directly inside the PoopPal repo, and are skipped otherwise.

`npm run dev` works before `settings.txt` is complete. It shows the name of each missing value. To look at the finished site with its real security headers, run `npx wrangler pages dev dist --port 8788`, and then open `http://localhost:8788`.

## Invite links

A link looks like `https://<domain>/i/#<code>`. Browsers do not send the part after `#`, so the code never reaches the server or its logs. Do not move it into the path or after a `?`.

The iPhone app opens an invite in two ways:

- **The link itself,** through the Associated Domains entry `applinks:<domain>`.
- **The button on `/i/`,** which opens `com.kurtjallo.pooppal://i/#<code>`. The button cannot use the `https` link, because Safari keeps links to the same site in the browser.

**Accept in the browser** on that page opens `/app/`, and hands over the code in the storage of the tab. A new tab gets `/app/#/invite/<code>` instead, and the web app removes the code from the address at once. The history of the browser still keeps each address that had the code.

Another app could register the same link type and receive the code. The code works once and expires after 48 hours, and the app asks before it accepts an invite.
