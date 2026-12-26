// The web app without a connection, and the way from one release to the next. See src/worker.js.
import { cpSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { serveSite } from "../site.mjs";
import { startSmallServer } from "../smallServer.mjs";
import { test as base, answer, button, expect, heading, kept, logPoop, openApp, openTab, tap, top } from "./app.ts";
import { folderOf } from "./build.ts";

type Site = Awaited<ReturnType<typeof serveSite>>;
const test = base.extend<{ web: Site }>({
	web: async ({}, use) => {
		const web = await serveSite(folderOf("alone"));
		await use(web);
		web.close();
	},
	site: async ({ web }, use) => use(web.url),
});

test.use({ serviceWorkers: "allow" });

/** The names of the kept builds, and every address in them. */
const keptFiles = (page: Page) => page.evaluate(async () => {
	const names = await caches.keys();
	const files = await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname)));
	return { names, files: files.flat().sort() };
});
const buildOf = (page: Page) => page.locator("#app").getAttribute("data-build");
/** Ready means that the worker has every file. */
const isReady = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
/** The person goes to another app, or comes back. */
const show = (page: Page, isVisible: boolean) => page.evaluate((isVisible) => {
	Object.defineProperty(document, "hidden", { configurable: true, value: !isVisible });
	Object.defineProperty(document, "visibilityState", { configurable: true, value: isVisible ? "visible" : "hidden" });
	document.dispatchEvent(new Event("visibilitychange"));
}, isVisible).catch(() => { /* the page loaded itself again */ });
const newTracker = "PoopPal is a new tracker.";

test("after one visit the app opens and works without a connection, with every picture", async ({ page, site, context }) => {
	await openApp(page, site);
	await logPoop(page);
	await isReady(page);
	await page.close();
	await context.setOffline(true);
	const later = await context.newPage();
	const failed: string[] = [];
	// The question for a new version may fail.
	later.on("requestfailed", (request) => { if (!request.url().endsWith("/app/sw.js")) failed.push(request.url()); });
	await later.goto(`${site}/app/`);
	await expect(button(later, /Smooth snake/)).toBeVisible();
	for (const color of ["Green", "Red"]) {
		await tap(later, "Log another");
		await answer(later, "Mushy", "Large", color);
		await expect(heading(later, color === "Red" ? "Your log is saved" : "Logged!")).toBeVisible();
		await tap(later, "Done");
	}
	for (const tab of ["Tracker", "Friends", "Settings", "Home"]) await openTab(later, tab);
	await later.goto(`${site}/app/#/tracker/patterns`);
	await later.reload();
	await expect(heading(later, "Your patterns")).toBeVisible();
	expect(await later.evaluate(() => document.fonts.ready.then(() => document.fonts.check("16px 'Baloo 2'")))).toBe(true);
	expect(await later.evaluate(() => [...document.images].filter((image) => image.complete && !image.naturalWidth).map(({ src }) => src))).toEqual([]);
	expect(failed).toEqual([]);
	await context.setOffline(false);
	await later.goto(`${site}/app/`);
	await expect(button(later, /Mushy, large, green/)).toBeVisible();
});

test("without a connection, a sign-in and the friends say so, and only files of the app are kept", async ({ context }) => {
	const server = await startSmallServer();
	const alex = server.addPerson("alex@people.example");
	alex.friends.set(alex.id, { friend_id: alex.id, display_name: "Bo", my_level: "times", pooped_today: false, last_pooped_at: null, poops_today: [] });
	const web = await serveSite(folderOf("accounts"), { server });
	const page = await context.newPage();
	await openApp(page, web.url);
	await isReady(page);
	const signIn = async (page: Page) => {
		await openTab(page, "Settings");
		await tap(page, /^Back up your log/);
		await tap(page, "Continue with email");
		await tap(page, "I already have an account");
		await top(page).getByLabel("Email").fill(alex.email);
		await top(page).getByLabel("Password", { exact: true }).fill("correct horse");
		await tap(page, "Sign in");
	};
	const says = (page: Page, text: string) => expect(top(page).getByText(text)).toBeVisible();

	await context.setOffline(true);
	await page.reload();
	await signIn(page);
	await says(page, "There is no connection. Your log is safe in this browser. Try again later.");
	await tap(page, "OK");
	await tap(page, "Back");
	await tap(page, "Continue with Google");
	await says(page, "There is no connection. Your log is safe in this browser. Try again later.");
	expect(page.url()).toContain(web.url);
	await tap(page, "OK");
	await tap(page, "Not now");

	await context.setOffline(false);
	await signIn(page);
	await says(page, "Backed up");
	await openTab(page, "Friends");
	await expect(page.getByRole("link", { name: /Bo/ })).toBeVisible();
	const { files } = await keptFiles(page);
	const list = await (await fetch(`${web.url}/app/sw.js`)).text();
	expect(files).toEqual([...list.matchAll(/^\t"(\/[^"]*)":/gm)].map(([, path]) => path).sort());

	await context.setOffline(true);
	await page.goto(`${web.url}/app/#/friends`);
	await page.reload();
	await says(page, "No connection. Your friends will show here later.");
	await page.goto(`${web.url}/app/#/friends/${alex.id}`);
	await says(page, "No connection. Your friends will show here later.");
	await page.goto(`${web.url}/app/#/settings/blocked`);
	await expect(top(page).getByText("No connection", { exact: true })).toBeVisible();
	await context.setOffline(false);
	await openTab(page, "Friends");
	await expect(page.getByRole("link", { name: /Bo/ })).toBeVisible();
	web.close();
	server.close();
});

test("a new release reaches a person who opens the app, and every open tab, and nothing of the old one stays", async ({ page, site, web, context }) => {
	await openApp(page, site);
	await isReady(page);
	const other = await context.newPage();
	await other.goto(`${site}/app/#/tracker`);
	await expect(heading(other, "Tracker")).toBeVisible();
	const old = await buildOf(page);
	web.dist = folderOf("next");
	await page.goto("about:blank");
	await page.goto(`${site}/app/`);
	// The page can start as the old one, and it changes by itself.
	await expect(page.getByText(newTracker)).toBeVisible();
	await expect(other.locator("#app")).not.toHaveAttribute("data-build", old!);
	await expect(heading(other, "Tracker")).toBeVisible();
	expect((await keptFiles(page)).names).toEqual([`pooppal-app-${await buildOf(page)}`]);
	expect(await buildOf(other)).toBe(await buildOf(page));
	await page.close();
	await other.close();
	await context.setOffline(true);
	const later = await context.newPage();
	await later.goto(`${site}/app/`);
	await expect(later.getByText(newTracker)).toBeVisible();
});

test("a new release waits until an open log is closed, and until the person looks away", async ({ page, site, web }) => {
	await openApp(page, site);
	await isReady(page);
	const old = await buildOf(page);
	await tap(page, "Yes, log it!");
	await tap(page, /^Mushy\./);
	web.dist = folderOf("next");
	await show(page, false);
	await show(page, true);
	await expect.poll(async () => (await keptFiles(page)).names.join()).not.toContain(old!);
	await page.waitForTimeout(1500);
	await show(page, false);
	await page.waitForTimeout(1500);
	await show(page, true);
	// The page is still the old one, and it finishes the log.
	expect(await buildOf(page)).toBe(old);
	await tap(page, "Large");
	await tap(page, "Brown");
	await expect(heading(page, "Logged!")).toBeVisible();
	await tap(page, "Done");
	await expect(button(page, /Mushy, large, brown/)).toBeVisible();
	await page.waitForTimeout(1500);
	expect(await buildOf(page)).toBe(old);
	await show(page, false);
	await expect(page.getByText(newTracker)).toBeVisible();
	await expect(button(page, /Mushy, large, brown/)).toBeVisible();
});

test("a release that has not fully arrived changes nothing, and one that has does", async ({ page, site, web, context }) => {
	await openApp(page, site);
	await isReady(page);
	const old = await buildOf(page);
	web.dist = folderOf("next");
	// Another part of the network still has the old page, or a Wi-Fi answers everything with its own.
	let asked = 0;
	web.change = (path) => path === "/pictures/hello.webp" ? (asked++, Buffer.from("<html>Sign in to this Wi-Fi</html>")) : undefined;
	await show(page, true);
	await expect.poll(() => asked).toBeGreaterThan(0);
	await expect.poll(async () => (await keptFiles(page)).names).toEqual([`pooppal-app-${old}`]);
	await context.setOffline(true);
	await page.reload();
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	expect(await buildOf(page)).toBe(old);
	await context.setOffline(false);
	web.change = () => undefined;
	await show(page, true);
	await expect(page.getByText(newTracker)).toBeVisible();
});

test("a release that does not even start is replaced by the next one", async ({ page, site, web }, testInfo) => {
	const broken = testInfo.outputPath("broken");
	cpSync(folderOf("alone"), broken, { recursive: true });
	for (const name of readdirSync(join(broken, "_astro"))) if (name.endsWith(".js")) writeFileSync(join(broken, "_astro", name), "undefined.start();");
	web.dist = broken;
	const other = await page.context().newPage();
	await other.goto(`${site}/app/`);
	await other.evaluate(() => navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" }).then(() => navigator.serviceWorker.ready).then(() => true));
	await other.reload();
	await expect(other.locator("#app")).toBeEmpty();
	web.dist = folderOf("next");
	await other.goto("about:blank");
	await expect.poll(async () => {
		await other.goto(`${site}/app/`);
		return other.getByRole("heading", { name: "Welcome to PoopPal!" }).isVisible();
	}, { intervals: [500] }).toBe(true);
	await other.close();
});

test("WORKS_OFFLINE = off removes the worker and its files from every browser, and keeps the log", async ({ page, site, web }) => {
	await openApp(page, site);
	await logPoop(page);
	await isReady(page);
	web.dist = folderOf("off");
	await page.goto("about:blank");
	await page.goto(`${site}/app/`);
	await expect(button(page, /Smooth snake/)).toBeVisible();
	await expect.poll(() => keptFiles(page)).toEqual({ names: [], files: [] });
	await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
	await page.reload();
	await expect(button(page, /Smooth snake/)).toBeVisible();
	expect(await buildOf(page)).toBe("");
	expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
	// And it can come back.
	web.dist = folderOf("next");
	await page.reload();
	await expect(page.getByText(newTracker)).toBeVisible();
	await isReady(page);
	expect((await keptFiles(page)).names).toHaveLength(1);
});

test("no other script can become the worker, and the worker leaves the other pages alone", async ({ context, site }) => {
	// The browser complains about the script below, as it should.
	const page = await context.newPage();
	await openApp(page, site);
	await isReady(page);
	const problem = await page.evaluate(() => navigator.serviceWorker.register("/app/manifest.webmanifest?.js", { scope: "/app/other/" }).then(() => "allowed", ({ name }) => name));
	expect(problem).toBe("SecurityError");
	await context.setOffline(true);
	for (const path of ["/", "/privacy/", "/support/", "/i/"]) await expect(page.goto(site + path)).rejects.toThrow();
	await context.setOffline(false);
	await page.goto(`${site}/support/`);
	expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
	expect(await kept(context)).not.toContain("support");
});
