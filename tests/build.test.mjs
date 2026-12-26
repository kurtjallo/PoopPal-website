import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseSettings } from "../src/settings.ts";
import { checkSite, headersFor } from "../check.ts";
import { build, copyWebsite, good, serve, settingsText } from "./helpers.mjs";

const problems = (changes) => parseSettings(settingsText({ ...good, ...changes })).problems;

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
	const { applinks, webcredentials } = JSON.parse(read(".well-known/apple-app-site-association"));
	assert.deepEqual(applinks.details[0].appIDs, ["Q7RT2M9XKD.com.kurtjallo.PoopPal"]);
	assert.deepEqual(webcredentials, { apps: ["Q7RT2M9XKD.com.kurtjallo.PoopPal"] });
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
	const optional = ["APPLE_TEAM_ID", "APP_STORE_LINK", "GOOGLE_WEB_CLIENT_ID", "TURNSTILE_SITE_KEY"];
	for (const name of Object.keys(good).filter((name) => !optional.includes(name))) assert.match(result.stderr, new RegExp(`${name} is missing`));
	for (const name of optional) assert.ok(!result.stderr.includes(name), name);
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
		SUPABASE_URL: ["http://sampleprojectsamples.supabase.co", "https://sampleprojectsamples.supabase.co/", "https://evil.app", "https://sampleprojectsamples.supabase.co.evil.app", "https://x.supabase.co; script-src *"],
		// A secret key or an old key that can do everything must never get into the web app.
		SUPABASE_KEY: ["sb_secret_sampleSampleSampleSample", "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.c2ln", "sb_publishable_", "sb_publishable_sampleSampleSample\"><x"],
		EMAIL_SIGN_IN: ["yes", "ON", "true"],
		WORKS_OFFLINE: ["yes", "ON", "true"],
		GOOGLE_WEB_CLIENT_ID: ["123-abc", "123-abc.apps.googleusercontent.com.evil.app", "GOCSPX-sampleSecret"],
		TURNSTILE_SITE_KEY: ["1x00000000000000000000AA", "key", "0x4 script-src *"],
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

test("an email sign-in needs the check for robots", () => {
	assert.deepEqual(problems({ TURNSTILE_SITE_KEY: "" }).map((problem) => problem.split(" ")[0]), ["TURNSTILE_SITE_KEY"]);
	assert.deepEqual(problems({ TURNSTILE_SITE_KEY: "", EMAIL_SIGN_IN: "off" }), []);
});

test("mistakes in the file itself are reported", () => {
	const { problems } = parseSettings(`${settingsText(good)}DOMIAN = pal.app\nDOMAIN = pal.app\nhello\n`);
	assert.equal(problems.length, 3);
	const windows = parseSettings("\uFEFF" + settingsText(good).replaceAll("\n", "\r\n"));
	assert.deepEqual(windows.problems, []);
	assert.equal(windows.values.DOMAIN, good.DOMAIN);
});

const appPolicy = (dist) => headersFor("/app/", readFileSync(join(dist, "_headers"), "utf8"))["content-security-policy"];

test("without an Apple team there is no link file, and the site still works", async (t) => {
	const folder = copyWebsite(t, { APPLE_TEAM_ID: "" });
	assert.equal(build(folder).status, 0);
	const dist = join(folder, "dist");
	assert.ok(!existsSync(join(dist, ".well-known/apple-app-site-association")));
	assert.deepEqual(await checkSite(await serve(t, dist), dist), []);
});

test("the web app gets its settings, and may talk only to our server", (t) => {
	const folder = copyWebsite(t, { EMAIL_SIGN_IN: "off", TURNSTILE_SITE_KEY: "" });
	assert.equal(build(folder).status, 0);
	const dist = join(folder, "dist");
	const html = readFileSync(join(dist, "app/index.html"), "utf8");
	for (const value of [good.SUPABASE_URL, good.SUPABASE_KEY, good.GOOGLE_WEB_CLIENT_ID]) assert.ok(html.includes(`"${value}"`), value);
	assert.equal(JSON.parse(readFileSync(join(dist, "app/manifest.webmanifest"), "utf8")).name, good.APP_NAME);
	const policy = appPolicy(dist);
	assert.match(policy, new RegExp(`connect-src ${good.SUPABASE_URL};`));
	assert.doesNotMatch(policy, /unsafe|cloudflare|\*|,/);
	// Every other page may still contact nobody.
	const other = headersFor("/privacy/", readFileSync(join(dist, "_headers"), "utf8"))["content-security-policy"];
	assert.match(other, /default-src 'none'/);
	assert.doesNotMatch(other, /connect-src/);
});

/** The build number and the files of the worker. */
function workerOf(dist) {
	const text = readFileSync(join(dist, "app/sw.js"), "utf8");
	return { text, build: text.match(/^const build = "([0-9a-f]{16})";$/m)?.[1], files: JSON.parse(text.match(/^const files = (\{[^}]*\});$/m)?.[1] ?? "null") };
}

test("the worker keeps exactly the files of the web app, and knows what is in each of them", (t) => {
	const lists = [{}, { EMAIL_SIGN_IN: "off", GOOGLE_WEB_CLIENT_ID: "" }].map((changes) => {
		const folder = copyWebsite(t, changes);
		assert.equal(build(folder).status, 0);
		const dist = join(folder, "dist");
		const { files } = workerOf(dist);
		for (const [path, hash] of Object.entries(files)) {
			assert.equal(createHash("sha256").update(readFileSync(join(dist, path, path.endsWith("/") ? "index.html" : ""))).digest("hex"), hash, path);
		}
		return Object.keys(files).map((path) => path.replace(/\.[\w-]{8}\.(js|css)$/, ".*.$1"));
	});
	const pictures = readdirSync(new URL("../public/pictures", import.meta.url)).map((name) => `/pictures/${name}`);
	const always = [
		"/_astro/index.*.css", "/_astro/index.astro_astro_type_script_index_0_lang.*.js", "/app-icon-192.png", "/app-icon-512.png", "/app/", "/app/manifest.webmanifest",
		"/apple-touch-icon.png", "/favicon.ico", "/favicon.svg", "/fonts/baloo2.woff2", "/fonts/google-sans.ttf", ...pictures,
	];
	assert.deepEqual(lists.map((list) => list.sort()), [[...always, "/_astro/supabase.*.js"].sort(), always.sort()]);
});

test("each release is a new build for the worker, also if only a setting or a header changed", (t) => {
	const folder = copyWebsite(t, {});
	const dist = join(folder, "dist");
	const release = (changes) => {
		writeFileSync(join(folder, "settings.txt"), settingsText({ ...good, ...changes }));
		assert.equal(build(folder).status, 0);
		const { build: number } = workerOf(dist);
		assert.ok(readFileSync(join(dist, "app/index.html"), "utf8").includes(`data-build="${number}"`));
		return number;
	};
	const first = release({});
	assert.equal(release({}), first);
	const settings = release({ GOOGLE_WEB_CLIENT_ID: "" });
	const headers = join(folder, "public/_headers");
	writeFileSync(headers, readFileSync(headers, "utf8").replace("camera=()", "camera=(), usb=()"));
	assert.equal(new Set([first, settings, release({})]).size, 3);
});

test("only the worker of this website may run, and it may load only from this website", (t) => {
	const folder = copyWebsite(t, {});
	assert.equal(build(folder).status, 0);
	const dist = join(folder, "dist");
	assert.match(appPolicy(dist), /; worker-src https:\/\/sample-pal\.pages\.dev\/app\/sw\.js;/);
	const headers = headersFor("/app/sw.js", readFileSync(join(dist, "_headers"), "utf8"));
	assert.equal(headers["content-security-policy"], "default-src 'none'; connect-src 'self'");
	assert.equal(headers["cache-control"], "no-cache");
});

test("WORKS_OFFLINE = off replaces the worker with one that keeps nothing and answers nothing", (t) => {
	const folder = copyWebsite(t, { WORKS_OFFLINE: "off" });
	assert.equal(build(folder).status, 0);
	const { text, files } = workerOf(join(folder, "dist"));
	assert.equal(files, null);
	assert.match(text, /registration\.unregister\(\)/);
	assert.doesNotMatch(text, /fetch/);
	assert.match(readFileSync(join(folder, "dist/app/index.html"), "utf8"), /data-build=""/);
});

test("without a way to sign in, the web app may contact nobody", (t) => {
	const folder = copyWebsite(t, { EMAIL_SIGN_IN: "off", GOOGLE_WEB_CLIENT_ID: "" });
	assert.equal(build(folder).status, 0);
	assert.match(appPolicy(join(folder, "dist")), /connect-src 'none'/);
	assert.doesNotMatch(appPolicy(join(folder, "dist")).replace(/worker-src [^;]*/, ""), /https:/);
});

test("without a way to sign in, the invite page offers only the iPhone app", (t) => {
	const pages = (changes) => {
		const folder = copyWebsite(t, changes);
		assert.equal(build(folder).status, 0);
		return ["i", "support"].map((name) => readFileSync(join(folder, "dist", name, "index.html"), "utf8"));
	};
	const [[on], [off, support]] = [pages({}), pages({ EMAIL_SIGN_IN: "off", GOOGLE_WEB_CLIENT_ID: "", TURNSTILE_SITE_KEY: "" })];
	assert.match(on, /Accept in the browser/);
	assert.doesNotMatch(off, /in the browser|web app|id="browser"/);
	assert.match(off, /class="btn" id="open"/);
	assert.doesNotMatch(support, /Accept in the browser/);
});

test("the check for robots may load only from Cloudflare", (t) => {
	const folder = copyWebsite(t, {});
	assert.equal(build(folder).status, 0);
	const policy = appPolicy(join(folder, "dist"));
	assert.match(policy, /script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
	assert.match(policy, /frame-src https:\/\/challenges\.cloudflare\.com;/);
});

test("the key in settings.txt is publishable", () => {
	const { values } = parseSettings(readFileSync(new URL("../settings.txt", import.meta.url), "utf8"));
	assert.match(values.SUPABASE_KEY, /^sb_publishable_/);
});

test("hostile text is shown as text and cannot use the page's own features", (t) => {
	const attack = `<script>alert("1")</script> & 'x' $& $1`;
	const folder = copyWebsite(t, { LEGAL_NAME: attack, APP_NAME: `"><img src=x> & Co` });
	assert.equal(build(folder).status, 0);
	const html = readFileSync(join(folder, "dist/privacy/index.html"), "utf8");
	const outsideQuotes = (text) => text.replace(/="[^"]*"/g, "");
	assert.doesNotMatch(outsideQuotes(html), /<script|<img src=x/);
	assert.ok(html.includes("&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt; &amp; &#39;x&#39; $&amp; $1 runs"));
	// Guides are Markdown, so they need their own look.
	assert.doesNotMatch(outsideQuotes(readFileSync(join(folder, "dist/guides/stop-sharing/index.html"), "utf8")), /<img src=x/);
});

test("a new text file is a new page, in the list and in the site map", (t) => {
	const folder = copyWebsite(t, {});
	const guide = join(folder, "src/content/guides/sample-guide.md");
	writeFileSync(guide, "---\ntitle: Sample guide\ndescription: A sample for {{APP_NAME}}.\n---\nWelcome to **{{APP_NAME}}**.\n");
	assert.equal(build(folder).status, 0);
	const read = (path) => readFileSync(join(folder, "dist", path), "utf8");
	assert.match(read("guides/sample-guide/index.html"), /<h1>Sample guide<\/h1>[^]*Welcome to <strong>Sample Pal<\/strong>/);
	assert.match(read("guides/sample-guide/index.html"), /<meta name="description" content="A sample for Sample Pal\."/);
	assert.match(read("guides/index.html"), /href="\/guides\/sample-guide\/"[^>]*>Sample guide</);
	assert.match(read("sitemap.xml"), /\/guides\/sample-guide\//);

	writeFileSync(guide, "---\ntitle: Sample guide\ndescription: A sample.\n---\n{{NO_SUCH_NAME}}\n");
	const result = build(folder);
	assert.equal(result.status, 1);
	assert.match(result.stdout + result.stderr, /NO_SUCH_NAME.* is not in settings/);
	assert.ok(!existsSync(join(folder, "dist")));
});
