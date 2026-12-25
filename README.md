# PoopPal website

The website of [PoopPal](https://github.com/kurtjallo/PoopPal). It is a static site for Cloudflare Pages: plain HTML and CSS, with one small script on the invite page. You fill in one file, and two commands do the rest. You need Node.js 22 or later. There is nothing to install.

| Path | Purpose |
|---|---|
| `settings.txt` | Every value that only the owner knows, such as the app name and the domain |
| `public/` | The pages, with `{{NAME}}` where a value from `settings.txt` goes |
| `build.mjs` | Checks the values and writes the finished site to `dist/`, which Git ignores |
| `check.mjs` | Compares a running site with `dist/`: pages, links, headers, and the Apple link file |
| `publish.sh` | Builds, runs every check, asks you, and puts the site online |
| `tests/` | Tests for all of this, and for the words and links that must match the app |

The pages are `/`, `/privacy/`, `/support/`, and `/i/`. The last one opens when someone taps an invite link and does not have the app. `/.well-known/apple-app-site-association` tells iPhones that the app opens `/i/` links.

## Publish

1. Fill in `settings.txt`. Notes in the file explain each value.
2. Run `node build.mjs`. It lists each missing or wrong value. Repeat until it says that the site is built.
3. **Get the privacy policy reviewed by a lawyer.** Nobody has reviewed it yet. The note at the top of `public/privacy/index.html` lists what to ask. The build removes that note.
4. In the Supabase dashboard, go to **Authentication > Audit Logs** and turn off **Write audit logs to the database**. While it is on, the database keeps each login with the person's email address. [The server guide](https://github.com/kurtjallo/PoopPal/blob/main/supabase/README.md) explains how to check it.
5. One time only, connect Cloudflare and create the project:

	```sh
	npx wrangler@4 login
	npx wrangler@4 pages project create <PAGES_PROJECT> --production-branch main
	```

6. Run `./publish.sh`. It works on a private copy, so later edits cannot change what goes online. It shows the target, and it uploads only after you type the domain.
7. The first time, the last check fails, because the domain is not connected yet. In the Cloudflare dashboard, open the Pages project and add the domain under **Custom domains**. Keep Web Analytics off. If the domain is on Cloudflare, also turn off **Email Address Obfuscation**, because it changes the pages.
8. When the domain is active, run `node build.mjs && node check.mjs https://<domain>`.
9. Add `INVITE_DOMAIN = <domain>` to `Config/Local.xcconfig`, and build the app again. On a real iPhone, tap an invite link in Messages, once with the app installed and once without it.

For every later change, run `./publish.sh` again. Apple can take a day to notice a change in its link file.

### Add the App Store link

App Store review needs a live privacy policy and support page, so the site goes live first and says that the app is coming soon. When people can download it, fill in `APP_STORE_LINK` and publish again.

## Change things

- **The name:** change `APP_NAME` in `settings.txt`. The bundle ID and the link type `com.kurtjallo.pooppal` stay the same.
- **The pictures:** replace these files in `public/`, and keep the same names. If a new picture has another shape, change its `width` and `height` in the page.
	- `logo.svg` is next to the name on every page. `favicon.svg`, `favicon.ico`, and `apple-touch-icon.png` are the icons.
	- `pictures/*.webp` are the capybaras. The home page uses all of them except `oops.webp`, which is on the 404 page. `friends.webp` is also on the invite page, `privacy.webp` on the privacy policy, and `hello.webp` on the support page.
	- `pictures/tiles-*.svg` are the bathroom walls. Their colors match `--sky`, `--mint`, and `--purple` in `style.css`.
	- `link-preview.jpg` appears when someone shares a link. **It has the app name in it,** so replace it if the name changes.
- **The look:** `public/style.css` starts with the colors, which come from the app. As in the app, the capybara never appears next to health advice.
- **The demo on the home page:** it uses radio buttons and CSS, without a script. It saves and sends nothing. If the app gets a new shape, size, or color, a test tells you to add it here too.
- **The font:** all text uses Baloo 2: extra bold for titles, and lighter for everything else. `public/fonts/` has its Latin letters in one file with every weight from 400 to 800, and its license.
- **The privacy policy:** compare it with the code each time the app or the server stores something new. Update `LAST_UPDATED`.
- **A part that depends on a value:** `<!-- if NAME -->`, `<!-- else -->`, and `<!-- end -->`. See `build.mjs`.

Run the tests with `node --test tests/*.test.mjs`. Some of them compare the site with the app. They run only if this folder is directly inside the PoopPal repo, and are skipped otherwise.

To look at the built site, run `npx wrangler@4 pages dev dist --port 8788`, and then open `http://localhost:8788`.

## Invite links

A link looks like `https://<domain>/i/#<code>`. Browsers do not send the part after `#`, so the code never reaches the server or its logs. Do not move it into the path or after a `?`.

The app opens an invite in two ways:

- **The link itself,** through the Associated Domains entry `applinks:<domain>`.
- **The button on `/i/`,** which opens `com.kurtjallo.pooppal://i/#<code>`. The button cannot use the `https` link, because Safari keeps links to the same site in the browser.

Another app could register the same link type and receive the code. The code works once and expires after 48 hours, and the app asks before it accepts an invite.
