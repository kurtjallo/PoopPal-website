// What happens to the log while the server is slow, broken, or missing. The server is a small one in memory, so GitHub runs these too.
import type { Page } from "@playwright/test";
import { serveSite } from "../site.mjs";
import { gate, startSmallServer } from "../smallServer.mjs";
import { button, expect, heading, kept, logPoop, openApp, openTab, reload, tap, test as base, top } from "./app.ts";
import { folderOf } from "./build.ts";

type Server = Awaited<ReturnType<typeof startSmallServer>>;
type Call = Parameters<Server["fault"]>[0];

const test = base.extend<{ server: Server }>({
	server: async ({}, use) => {
		const server = await startSmallServer();
		await use(server);
		server.close();
	},
	site: async ({ server }, use) => {
		const site = await serveSite(folderOf("accounts"), { server });
		await use(site.url);
		site.close();
	},
});

const email = "alex@people.example";
const isUpload = ({ method, path }: Call) => method === "POST" && path.endsWith("/entries");
const isDownload = ({ method, path }: Call) => method === "GET" && path.endsWith("/entries");
const isRenewal = ({ search }: Call) => search.get("grant_type") === "refresh_token";
const shapesOf = (person: ReturnType<Server["addPerson"]>) => [...person.entries.values()].map(({ shape }) => shape);
const backedUp = (page: Page) => expect(top(page).getByText("Backed up", { exact: true })).toBeVisible();

async function signIn(page: Page): Promise<void> {
	await openTab(page, "Settings");
	await tap(page, /^Back up your log/);
	await tap(page, "Continue with email");
	await tap(page, "I already have an account");
	await top(page).getByLabel("Email").fill(email);
	await top(page).getByLabel("Password", { exact: true }).fill("correct horse");
	await tap(page, "Sign in");
	await backedUp(page);
}

/** Changes the smooth snake on Home to something liquid. */
async function edit(page: Page): Promise<void> {
	await tap(page, /Smooth snake/);
	await tap(page, /^Liquid\./);
	await tap(page, "Large");
	await tap(page, "Green");
	await tap(page, "Done");
	await expect(button(page, /Liquid, large, green/)).toBeVisible();
}

/** Two tabs of one browser, both on Home and signed in. */
async function twoTabs(page: Page, site: string): Promise<Page> {
	const other = await page.context().newPage();
	await other.goto(`${site}/app/`);
	await expect(other.getByRole("navigation", { name: "Tabs" })).toBeVisible();
	return other;
}

test("a slow upload of one tab does not undo a newer edit of another tab", async ({ page, site, server }) => {
	const alex = server.addPerson(email);
	await openApp(page, site);
	await signIn(page);
	const other = await twoTabs(page, site);
	const late = gate();
	let uploads = 0;
	server.fault = (call) => isUpload(call) && ++uploads === 1 ? { before: late.wait } : undefined;
	await logPoop(page);
	await edit(other);
	// Long enough for an upload that does not wait for its turn.
	await other.waitForTimeout(700);
	await openTab(other, "Settings");
	await expect(top(other).getByText("Backing up", { exact: true })).toBeVisible();
	late.open();
	await backedUp(other);
	await expect.poll(() => shapesOf(alex)).toEqual([7]);
	await other.reload();
	await backedUp(other);
	await openTab(other, "Home");
	await expect(button(other, /Liquid, large, green/)).toBeVisible();
	expect(shapesOf(alex)).toEqual([7]);
});

test("a slow download of one tab does not undo a newer edit of another tab", async ({ page, site, server }) => {
	const alex = server.addPerson(email);
	await openApp(page, site);
	await logPoop(page);
	await signIn(page);
	const other = await twoTabs(page, site);
	await expect.poll(() => server.calls.filter(isDownload).length).toBeGreaterThan(2);
	const late = gate();
	let downloads = 0;
	server.fault = (call) => isDownload(call) && ++downloads === 1 ? { after: late.wait } : undefined;
	await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
	await expect.poll(() => downloads).toBe(1);
	await edit(other);
	await other.waitForTimeout(700);
	late.open();
	await expect.poll(() => shapesOf(alex)).toEqual([7]);
	await other.waitForTimeout(500);
	await expect(button(other, /Liquid, large, green/)).toBeVisible();
});

test("a sign-out that cannot delete the log says so on every tab of the app, and nobody is signed in", async ({ page, site, server }) => {
	server.addPerson(email);
	await openApp(page, site);
	await logPoop(page);
	await signIn(page);
	await page.evaluate(() => {
		const { clear } = IDBObjectStore.prototype;
		IDBObjectStore.prototype.clear = () => { throw new DOMException("broken", "UnknownError"); };
		Object.assign(window, { repair: () => { IDBObjectStore.prototype.clear = clear; } });
	});
	await page.getByRole("link", { name: /Alex/ }).click();
	await tap(page, "Sign out");
	await button(page, "Sign out and delete the log here").hover();
	await page.waitForTimeout(700);
	await tap(page, "Sign out and delete the log here");
	await expect(heading(page, "Your log could not be deleted")).toBeVisible();
	expect(await kept(page.context())).not.toContain("access_token");
	const deleteIt = async () => {
		await button(page, "Delete the log").hover();
		await page.waitForTimeout(700);
		await tap(page, "Delete the log");
	};
	await deleteIt();
	await expect(heading(page, "Your log could not be deleted")).toBeVisible();
	await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
	await deleteIt();
	await expect(button(page, /^Back up your log/)).toBeVisible();
	await openTab(page, "Home");
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	expect(await kept(page.context())).not.toMatch(/occurred_at|access_token/);
});

test("a login service that is too busy signs nobody out", async ({ page, site, server }) => {
	server.addPerson(email);
	await openApp(page, site);
	await signIn(page);
	await page.evaluate(() => {
		const login = JSON.parse(localStorage.getItem("pooppal.login")!);
		localStorage.setItem("pooppal.login", JSON.stringify({ ...login, expires_at: 1 }));
	});
	server.fault = (call) => isRenewal(call) ? { status: 429, body: { code: 429, error_code: "over_request_rate_limit", msg: "Request rate limit reached" } } : undefined;
	await page.reload();
	await expect.poll(() => server.calls.filter(isRenewal).length).toBeGreaterThan(0);
	await page.waitForTimeout(500);
	server.fault = () => undefined;
	await page.reload();
	await openTab(page, "Settings");
	await backedUp(page);
});

test("the log opens while the code for the server is missing, and the backup works when it is there", async ({ page, site, server }) => {
	const alex = server.addPerson(email);
	await openApp(page, site);
	await signIn(page);
	let isMissing = true;
	await page.route(/\/_astro\/supabase/, (route) => isMissing ? route.abort() : route.continue());
	await page.reload();
	await expect(heading(page, "Settings")).toBeVisible();
	await logPoop(page);
	await expect(heading(page, "1 time today!")).toBeVisible();
	await openTab(page, "Settings");
	await expect(top(page).getByText("Waiting for a connection")).toBeVisible();
	isMissing = false;
	await page.getByRole("link", { name: /Waiting for a connection/ }).click();
	await tap(page, "Back up now");
	await backedUp(page);
	expect(shapesOf(alex)).toEqual([4]);
});

test("the log opens while the code for the server is still on its way", async ({ page, site }) => {
	await openApp(page, site);
	await logPoop(page);
	await page.route(/\/_astro\/supabase/, () => {});
	await reload(page, { waitUntil: "commit" });
	await expect(heading(page, "1 time today!")).toBeVisible({ timeout: 5000 });
	await expect(button(page, "Sign up")).toBeVisible();
});

test("a question about a friend with a long name fits on the screen", async ({ page, site, server }) => {
	const id = crypto.randomUUID();
	server.addPerson(email).friends.set(id, { friend_id: id, display_name: "W".repeat(30), my_level: "times", pooped_today: false, last_pooped_at: null, poops_today: [] });
	await openApp(page, site);
	await signIn(page);
	await page.goto(`${site}/app/#/friends/${id}`);
	for (const question of ["Block", "Remove friend"]) {
		await tap(page, question);
		await expect(heading(page, /W\?$/)).toBeVisible();
		const [words, box] = await page.locator("dialog .dialog-body").evaluate((element) => [element.scrollWidth, element.clientWidth]);
		expect(words, question).toBeLessThanOrEqual(box);
		await tap(page, "Cancel");
	}
});

test("with a wrong clock the login is not renewed for each call, and the backup works", async ({ page, site, server }) => {
	const alex = server.addPerson(email);
	const hours = (count: number) => count * 3_600_000;
	// The clock of this browser is two hours fast, and then two hours slow.
	for (const ahead of [2, -2]) {
		server.now = () => Date.now() - hours(ahead);
		server.calls.length = 0;
		const context = await page.context().browser()!.newContext({ locale: "en-US" });
		const device = await context.newPage();
		await openApp(device, site);
		for (let count = 0; count < 3; count++) await logPoop(device);
		await signIn(device);
		expect(server.calls.filter(isRenewal).length, `${ahead} hours`).toBe(0);
		// Later, the login ends on the server.
		server.now = () => Date.now() - hours(ahead) + hours(1.5);
		await logPoop(device);
		await openTab(device, "Settings");
		await backedUp(device);
		await expect.poll(() => alex.entries.size).toBe(4);
		expect(server.calls.filter(isRenewal).length, `${ahead} hours`).toBe(1);
		alex.entries.clear();
		await context.close();
	}
});
