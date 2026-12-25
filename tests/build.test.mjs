import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { render } from "../build.mjs";
import { parseSettings } from "../settings.mjs";
import { copyWebsite, good, settingsText } from "./helpers.mjs";

const problems = (changes) => parseSettings(settingsText({ ...good, ...changes })).problems;
const build = (folder) => spawnSync("node", [join(folder, "build.mjs")], { encoding: "utf8" });

test("good settings build every page, with nothing left to fill in", (t) => {
	const folder = copyWebsite(t, {});
	const result = build(folder);
	assert.equal(result.status, 0, result.stderr);
	const read = (path) => readFileSync(join(folder, "dist", path), "utf8");
	for (const path of readdirSync(join(folder, "dist"), { recursive: true }).filter((path) => path.endsWith(".html"))) {
		assert.doesNotMatch(read(path), /\{\{|\[\[|<!--|PoopPal/, path);
		assert.match(read(path), /Sample Pal/, path);
	}
	assert.match(read("privacy/index.html"), /In effect from February 1, 2026\. Last updated January 31, 2026\./);
	assert.match(read("index.html"), /Coming soon to iPhone/);
	assert.match(read("i/index.html"), /property="og:image" content="https:\/\/sample-pal\.pages\.dev\/link-preview\.jpg"/);
	assert.match(read("robots.txt"), /Sitemap: https:\/\/sample-pal\.pages\.dev\/sitemap\.xml/);
	assert.match(read("sitemap.xml"), /<loc>https:\/\/sample-pal\.pages\.dev\/privacy\/<\/loc>/);
	const { applinks } = JSON.parse(read(".well-known/apple-app-site-association"));
	assert.deepEqual(applinks.details[0].appIDs, ["Q7RT2M9XKD.com.kurtjallo.PoopPal"]);
});

test("the App Store link replaces the notes about the download", (t) => {
	const link = "https://apps.apple.com/us/app/sample-pal/id1234567890";
	const folder = copyWebsite(t, { APP_STORE_LINK: link });
	assert.equal(build(folder).status, 0);
	for (const path of ["index.html", "i/index.html"]) {
		const html = readFileSync(join(folder, "dist", path), "utf8");
		assert.ok(html.includes(`href="${link}"`), path);
		assert.doesNotMatch(html, /coming soon/i);
	}
});

test("the policy mentions backups only if there are any", (t) => {
	const page = (changes) => {
		const folder = copyWebsite(t, changes);
		assert.equal(build(folder).status, 0);
		return readFileSync(join(folder, "dist/privacy/index.html"), "utf8");
	};
	const some = page({ BACKUP_RETENTION: "14 days" });
	assert.match(some, /Server backups.*14 days/);
	const none = page({ BACKUP_RETENTION: "none" });
	assert.doesNotMatch(none, /Server backups/);
});

test("empty settings stop the build, name each value, and remove an old build", (t) => {
	const folder = copyWebsite(t, {});
	assert.equal(build(folder).status, 0);
	writeFileSync(join(folder, "settings.txt"), settingsText(Object.fromEntries(Object.keys(good).map((name) => [name, ""]))));
	const result = build(folder);
	assert.equal(result.status, 1);
	for (const name of Object.keys(good).filter((name) => name !== "APP_STORE_LINK")) assert.match(result.stderr, new RegExp(`${name} is missing`));
	assert.doesNotMatch(result.stderr, /APP_STORE_LINK/);
	assert.ok(!existsSync(join(folder, "dist")));
});

test("wrong values are refused", () => {
	const wrong = {
		APP_NAME: ["a".repeat(31), "TODO", "[[APP_NAME]]", "Pal\u202Elog"],
		DOMAIN: ["https://pal.app", "pal.app/", "pal", "example.com", "www.example.org", "pal.test", "localhost", "127.0.0.1", "Pal.app", "-pal.app", "pal..app", "pal app.com", 'pal.app"><script>'],
		PAGES_PROJECT: ["Pal", "-pal", "pal;rm", "$(id)", "a".repeat(59)],
		APPLE_TEAM_ID: ["ABC", "abcdefghij", "XXXXXXXXXX", "ABCDE12345", "1234567890", "ABCDEFGHIJ", "Q7RT2M9XK!"],
		LEGAL_NAME: ["<your name>", "TBD"],
		CONTACT_EMAIL: ["me", "me@", "me@example.com", "a@b@pal.app", "a b@pal.app", "me@pal.app?bcc=x@y.com", '"><script>@pal.app'],
		POSTAL_ADDRESS: ["Here"],
		EFFECTIVE_DATE: ["2027-02-30", "31/01/2027", "soon"],
		LAST_UPDATED: ["2099-01-01"],
		LOG_RETENTION: ["a while", "0 days", "7"],
		BACKUP_RETENTION: ["no", "0 days"],
		APP_STORE_LINK: ["https://apps.apple.com/app/idAPP_ID", "https://evil.app/id1234567890", "javascript:alert(1)"],
	};
	for (const [name, values] of Object.entries(wrong)) {
		for (const value of values) {
			const found = problems({ [name]: value });
			assert.equal(found.length, 1, `${name} = ${value}: ${found}`);
			assert.ok(found[0].startsWith(name), found[0]);
		}
	}
	assert.deepEqual(problems({}), []);
});

test("mistakes in the file itself are reported", () => {
	const { problems } = parseSettings(`${settingsText(good)}DOMIAN = pal.app\nDOMAIN = pal.app\nhello\n`);
	assert.equal(problems.length, 3);
	const windows = parseSettings("\uFEFF" + settingsText(good).replaceAll("\n", "\r\n"));
	assert.deepEqual(windows.problems, []);
	assert.equal(windows.values.DOMAIN, good.DOMAIN);
});

test("hostile text is shown as text and cannot use the page's own features", (t) => {
	const attack = `<script>alert("1")</script> & 'x' $& $1`;
	const folder = copyWebsite(t, { LEGAL_NAME: attack, APP_NAME: `"><img src=x> & Co` });
	assert.equal(build(folder).status, 0);
	const html = readFileSync(join(folder, "dist/privacy/index.html"), "utf8");
	assert.doesNotMatch(html, /<script|<img src=x/);
	assert.ok(html.includes("&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt; &amp; &#39;x&#39; $&amp; $1 runs"));
	assert.equal(render("{{A}}", { A: "{{B}}<!-- if B -->", B: "secret" }), "{{B}}&lt;!-- if B --&gt;");
	assert.throws(() => render("{{NO_SUCH_NAME}}", {}), /not in settings/);
});
