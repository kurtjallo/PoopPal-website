// The web app must say and look the same as the iPhone app. words.txt and colors.json come from the app. See parity/generate.sh.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { webWords } from "./parity/words.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../../src/app/app.css");

/** Every word that is not in the iPhone app, with the reason. */
const onlyOnTheWeb = {
	"The app says \"on this phone\", which is wrong for a browser": [
		"Your log is only in this browser. If you clear the data of the browser or lose this device, you lose the log.",
		"There is no connection. Your log is safe in this browser. Try again later.", "Something went wrong. Your log is safe in this browser. Try again later.",
		"Your answer stays in this browser.", "The log in this browser was not deleted. Try again.", "Keep the log in this browser", "Delete the log in this browser",
		
		"The app could not get your whole backup. Logs from another device may be missing here. If you delete your account now, those logs are gone for good.",
		"Your log stays in this browser, and nobody else sees it.", "In this browser", 
		"safe in this browser and will be sent later.",
		"Your backup stays on the server. Delete the log here if someone else will use this browser.", "Name not in this browser",
		"The names are saved only in the browser or on the phone where you blocked someone.", "in this browser will be added to your account.",
		"The log in this browser belongs to an account that someone asked to delete in this browser. Add it to your account only if it is your log.",
		"The log in this browser belongs to another account. To keep it private, the app will not add it to yours.", "The last sign-in in this browser used",
		"Delete the log in this browser and continue", "Delete the log in this browser?",
		"Nothing was deleted. Try again, or restart your browser. Do not clear the data of the browser, because that deletes your log.",
	],
	"In a browser the login goes away before the log, because the tab can close in between": ["You are signed out, but the log is still in this browser."],
	"The iPhone app says this in two pieces": ["No connection. Your friends will show here later."],
	"There is no Sign in with Apple, and no notification from a browser": [
		"If you used Google before, go back and choose that.", "If you signed up with Google, go back and use Google.",
		"With Google, also an ID from Google. Google also gives us the name on your Google Account and a link to its picture.",
		"If you use Google, that company knows that you use this app.",
		"Which new poops your friends have not been told about yet, and when our server last handled a notification about you. Friends with the iPhone app can get notifications. Apple delivers them, and they show your name to your friends.",
		"The Apple login may not be cancelled. To remove it, open the Settings app on your iPhone, tap your name, and tap",
	],
	"The check for robots is on another branch of the app": [
		"We could not check that you are a person. Check your connection, and then try again.", "Tap the box to continue",
		"A company called Cloudflare first checks that you are not a robot. It gets your IP address and technical details about your browser, but not your email address or your log.",
	],
	"A browser has no share sheet on a computer, and can lose its data": [
		"The link was not copied. Try again.", "The link is copied. Paste it in a message to your friend.", "Copy the link", "The file was not made. Try again.",
		"Your log is only in this browser", "If you clear the data of the browser or lose this device, you lose the log.",
		"This browser can also delete it if you do not open PoopPal for 7 days.",
	],
	"People share browsers, so Home names the account": ["Your log goes to", "the signed-in"],
	"The web app needs an account": [
		"Sign up", "Sign up to start", "The log in this browser stays, but you need a new account to open it here again. You can delete it in the next step.",
		"You are signed out. Sign in again, and then change your name.", "Welcome back!", "Sign in to open your log.", "Your account keeps a backup of your log, and lets you add friends.",
		"The log in this browser joins your account when you sign in.", "PoopPal is for people who are 18 or over", "What our server stores", "Your log is in this browser, and a copy is on our server.", "Your log stays in this browser.",
	],
	"The server ends these links since the web app came, and the iPhone app does not say it yet": [
		"is not told. To be friends again, one of you needs a new invite. Your other open invite links stop working.",
	],
	"The page of a friend says each thing once": ["Also shape, size, and color", "If you have not pooped today, both Times choices show when you last did."],
	"The web app has no symptoms and no health messages": ["Every poop, with the time, shape, size, and color. If you delete a log, only a random ID stays."],
	"Names for screen readers that iOS gives by itself": ["Edit your log", ". Changes the time"],
};

test("every text is in the iPhone app too, except the ones on the list", () => {
	const app = read("parity/words.txt").replace(/\s+/g, " ");
	const missing = [...webWords(fileURLToPath(new URL("../../src/app", import.meta.url)))].filter(([text]) => !app.includes(text));
	assert.deepEqual(missing.map(([text]) => text).sort(), Object.values(onlyOnTheWeb).flat().sort());
});

const [light, dark] = [...css.matchAll(/:root\{[^}]*\}/g)].slice(0, 2)
	.map(([text]) => Object.fromEntries([...text.matchAll(/--([\w-]+):(#[0-9A-Fa-f]{6})/g)].map(([, name, value]) => [name, value.toUpperCase()])));

test("the colors are the app's own", () => {
	const names = { muted: "MutedText", green: "StoolGreen", brown: "StoolBrown", yellow: "StoolYellow", red: "StoolRed", black: "StoolBlack", "black-edge": "StoolBlackEdge", pale: "StoolPale", "pale-edge": "StoolPaleEdge" };
	const app = JSON.parse(read("parity/colors.json"));
	for (const [name, value] of Object.entries(light)) {
		const swift = names[name] ?? name.replace(/(^|-)(\w)/g, (_, __, letter) => letter.toUpperCase());
		assert.deepEqual([value, dark[name] ?? value], [app[swift]?.[0], app[swift]?.[1] ?? app[swift]?.[0]], `${name} is ${swift} in the app`);
	}
});

test("text has enough contrast in light and dark mode", () => {
	const luminance = (hex) => {
		const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const contrast = (a, b) => {
		const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
		return (high + 0.05) / (low + 0.05);
	};
	const [button, hover] = [...css.matchAll(/--button:(#[0-9A-F]{6})/g)].map(([, value]) => value);
	for (const [mode, c] of [["light", light], ["dark", { ...light, ...dark }]]) {
		const pairs = [
			...[c.screen, c.card].flatMap((back) => [c.cocoa, c.muted, c.action, c.danger].map((text) => [text, back])),
			...["sun-soft", "action-soft"].flatMap((back) => [[c.cocoa, c[back]], [c.action, c[back]], [c.muted, c[back]]]),
			[c.cocoa, c.line], [c.screen, c.action],
			...["header-blue", "header-teal", "header-yellow", "face-lilac", "face-pink"].map((back) => [c["on-header"], c[back]]),
			["#FFFFFF", button], ["#FFFFFF", hover],
			// Only icons are on these, and they need 3.
			...["tile-orange", "tile-pink", "tile-teal", "action-fill", "header-purple"].map((back) => ["#FFFFFF", c[back], 3]),
		];
		for (const [text, back, least = 4.5] of pairs) {
			const ratio = contrast(text, back);
			assert.ok(ratio >= least, `${mode}: ${text} on ${back} is ${ratio.toFixed(2)}`);
		}
	}
});

test("the styles load only our own files, and nothing in the page breaks the security rules", () => {
	assert.doesNotMatch(css, /url\((?!\/[^/])|@import/);
	const page = read("../../src/pages/app/index.astro");
	assert.doesNotMatch(page, /\sstyle=|\son\w+=|<style|is:inline/);
	const code = [...webWords(fileURLToPath(new URL("../../src/app", import.meta.url))).values()];
	for (const path of new Set(code)) assert.doesNotMatch(read(`../../src/app/${path}`), /dangerouslySetInnerHTML|innerHTML|console\./, path);
});
