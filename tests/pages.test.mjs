// The site must match the app, load nothing from elsewhere, and stay readable.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { build, copyWebsite } from "./helpers.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../public/style.css");
const folder = join(copyWebsite({ after: (clean) => process.on("exit", clean) }, {}));
const { status, stderr } = build(folder);
assert.equal(status, 0, stderr);
const site = (path) => readFileSync(join(folder, "dist", path), "utf8");
const html = readdirSync(join(folder, "dist"), { recursive: true }).filter((path) => path.endsWith(".html")).map((path) => [path, site(path)]);
// Tests also run on copies of this folder, which have no app next to them.
const hasApp = existsSync(new URL("../../PoopPal/Friends/InviteLink.swift", import.meta.url));

test("links and IDs match the app", { skip: !hasApp }, () => {
	const app = read("../../PoopPal/Friends/InviteLink.swift");
	const scheme = app.match(/appScheme = "([^"]+)"/)[1];
	const script = read("../src/scripts/invite.ts");
	assert.ok(app.includes('"https://\\($0)/i/#" } ?? "\\(Self.appScheme)://i/#"'), "the link form changed");
	assert.ok(script.includes(`\`${scheme}://i/#\${code}\``));
	const info = read("../../Config/Info.plist");
	assert.ok(info.includes(`<string>${scheme}</string>`));
	// iOS and the app must both use the domain of this site. Each reads its own setting.
	assert.match(info, /<key>InviteDomain<\/key>\s*<string>\$\(INVITE_DOMAIN\)<\/string>/);
	assert.match(app, /settings\["InviteDomain"\]/);
	assert.match(read("../../Config/PoopPal.entitlements"), /<string>applinks:\$\(INVITE_DOMAIN[:)]/);
	const codeRule = app.match(/wholeMatch\(of: \/(.+?)\/\)/)[1];
	assert.ok(script.includes(`/^${codeRule}$/`));

	const bundle = read("../../PoopPal.xcodeproj/project.pbxproj").match(/PRODUCT_BUNDLE_IDENTIFIER = (.+);/)[1];
	const { applinks: { details: [details] }, webcredentials } = JSON.parse(site(".well-known/apple-app-site-association"));
	assert.deepEqual(details, { appIDs: [`Q7RT2M9XKD.${bundle}`], components: [{ "/": "/i" }, { "/": "/i/*" }] });
	// Lets the iPhone save and fill in the password of an email account.
	assert.match(read("../../Config/PoopPal.entitlements"), /<string>webcredentials:\$\(INVITE_DOMAIN[:)]/);
	assert.deepEqual(webcredentials, { apps: details.appIDs });
});

test("words that the site quotes are still in the app", { skip: !hasApp }, () => {
	const quotes = {
		"AppTab": ["Home", "Tracker", "Friends", "Settings"],
		"Friends/AcceptInviteView": ["Add friend"],
		"Friends/Friend": ["Nothing", "Yes or no", "Times", "Times and details", "Not sharing", "Pooped today", "Nothing logged yet"],
		"Friends/FriendView": ["Remove friend"],
		"History/TrackerView": ["Add a poop"],
		"Friends/FriendsView": ["Invite a friend"],
		"Friends/InviteView": ["Create a link", "Send the link"],
		"Today/HomeView": ["Yes, log it!", "Log symptoms only", "Not yet", "No rush!"],
		"LogFlow/Questions": ["What did it look like?", "How big was it?", "What color was it?"],
		"LogFlow/ResultPages": ["Logged!"],
		"Patterns/PatternsText": ["You usually go", "about once a day"],
		"Settings/AccountSection": ["Sign in again", "Back up your log"],
		"Settings/EmailSignIn": ["Forgot password"],
		"Settings/SettingsView": ["Delete account", "Export your log"],
		"Settings/SharingSection": ["Pause sharing", "Blocked people"],
		"Settings/DeleteAccountView": ["Delete account anyway", "Delete the log on this phone"],
		"Notifications/NotificationViews": ["Friend updates"],
	};
	const allText = html.map(([, text]) => text).join();
	for (const [file, words] of Object.entries(quotes)) {
		const swift = read(`../../PoopPal/${file}.swift`);
		for (const text of words) {
			assert.ok(swift.includes(`"${text}"`), `the app no longer says "${text}"`);
			assert.ok(allText.includes(text), `the site no longer says "${text}"`);
		}
	}
});

test("the demo on the home page offers the same choices as the app", { skip: !hasApp }, () => {
	const app = read("../../PoopPal/Design/DisplayNames.swift");
	const home = site("index.html");
	for (const [name, type] of [["shape", "StoolShape"], ["size", "StoolSize"], ["color", "StoolColor"]]) {
		const names = app.split(`extension ${type} `)[1].split("var title")[1].split("\n\t}")[0];
		const titles = [...names.matchAll(/case [^:]+: "([^"]+)"/g)].map(([, title]) => title);
		const choices = [...home.matchAll(new RegExp(`name="${name}" id="${name}-(\\w+)".*?<span>([^<]+)</span>`, "g"))];
		assert.deepEqual(choices.map(([, , title]) => title), titles);
		// Without its rule, a choice would leave a gap in the words of the result.
		for (const [, id] of choices) assert.ok(css.includes(`.try:has(#${name}-${id}:checked) .is-${id}`), `${name}-${id} has no rule`);
	}
});

test("the demo results are announced, and the chosen answer survives high contrast mode", () => {
	const home = site("index.html");
	for (const part of ["result", "phone"]) assert.match(home.split(`<div class="${part}">`)[1].split("</section>")[0], /role="status" aria-atomic="true"/);
	assert.match(css, /@media \(forced-colors:active\)\{\s*input\[type=radio\]\{opacity:1/);
});

test("the site names only screens that the app has", { skip: !hasApp }, () => {
	const tabs = [...read("../../PoopPal/AppTab.swift").matchAll(/case \.\w+: "(\w+)"/g)].map(([, title]) => title);
	assert.equal(tabs.length, 4);
	for (const [path, text] of html) {
		const plain = text.replace(/<\/?strong>/g, "");
		for (const [, name] of plain.matchAll(/\bon the (\w+) (?:tab|screen)\b/g)) assert.ok(tabs.includes(name), `${path}: ${name}`);
		assert.doesNotMatch(plain, /\b(?:in|on|open) (?:Today|History|Patterns)\b/i, `${path}: an old screen name`);
	}
	const tracker = read("../../PoopPal/History/TrackerView.swift");
	assert.ok(tracker.includes("open(.edit(entry))") && tracker.includes('systemImage: "trash.fill"'), "editing or deleting a log changed");
});

test("the pages load files from this site only", () => {
	for (const [path, text] of html) {
		for (const [, target] of text.replace(/<link rel="canonical"[^>]*>/, "").matchAll(/(?:src|<link[^>]*href)="([^"]*)"/g)) assert.match(target, /^\/(?!\/)/, `${path}: ${target}`);
		assert.doesNotMatch(text, /\sstyle=|\son\w+=|<style|<script>/, `${path}: the security headers block inline code`);
	}
	assert.doesNotMatch(css, /url\((?!\/[^/])|@import/);
});

test("the name is only in the settings", () => {
	for (const [path, text] of html) assert.doesNotMatch(text, /PoopPal/, path);
});

test("text has enough contrast in light and dark mode", () => {
	const colors = (text) => Object.fromEntries([...text.matchAll(/--([\w-]+):(#[0-9A-Fa-f]{3,6})/g)].map(([, name, value]) => [name, value]));
	const [light, dark] = css.match(/:root\{[^}]*\}/g).map(colors);
	const luminance = (hex) => {
		const full = hex.length === 4 ? hex.replace(/[^#]/g, "$&$&") : hex;
		const [r, g, b] = [1, 3, 5].map((at) => parseInt(full.slice(at, at + 2), 16) / 255)
			.map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const contrast = (a, b) => {
		const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
		return (high + 0.05) / (low + 0.05);
	};
	for (const [mode, c] of [["light", light], ["dark", { ...light, ...dark }]]) {
		// Text on a strong color is always --ink, because those colors stay the same in dark mode.
		const pairs = [
			...[c.bg, c.card, c.soft].flatMap((back) => [[c.text, back], [c.mute, back], [c.link, back]]),
			[c.text, c.note], [c.link, c.note], [c.text, c["sun-soft"]],
			...["sky", "sky-floor", "mint", "mint-floor", "sun"].map((name) => [c.ink, c[name]]),
			["#fff", c.button], ["#fff", c["button-hover"]],
			// Only the large title is on purple, and large text needs 3.
			[c.ink, c.purple, 3],
		];
		for (const [text, back, least = 4.5] of pairs) {
			const ratio = contrast(text, back);
			assert.ok(ratio >= least, `${mode}: ${text} on ${back} is ${ratio.toFixed(2)}`);
		}
	}
});
