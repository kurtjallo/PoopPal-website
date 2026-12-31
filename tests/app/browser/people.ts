// People with accounts on the test server of stack.sh. Every step goes through the screens, as a person would do it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, type BrowserContext, type Page, test as base } from "@playwright/test";
import { serveSite } from "../site.mjs";
import { button, expect, heading, openApp, openTab, signUpPage, tap, top, watch } from "./app.ts";
import { folderOf } from "./build.ts";

const file = join(import.meta.dirname, "../../../.cache/stack.json");
export const stack: { url: string; key: string; google: string; control: string } | null = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;

async function ask(address: string, body?: unknown): Promise<string> {
	const response = await fetch(address, { method: body === undefined ? "GET" : "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
	const text = await response.text();
	if (!response.ok) throw new Error(text);
	return text;
}
export const sql = (query: string) => ask(`${stack!.control}/sql`, query);

export class Person {
	readonly name: string;
	/** New in every test, so a search for one person cannot find another. */
	readonly id = crypto.randomUUID();
	readonly email = `${this.id}@people.example`;
	readonly password = `correct horse ${this.id.slice(0, 8)}`;

	constructor(name: string) { this.name = `${name} ${this.id.slice(0, 6)}`; }

	emails = async (): Promise<string[]> => JSON.parse(await ask(`${stack!.control}/emails`, this.email));

	/** The code in the first, second, or later email. */
	async code(number = 1): Promise<string> {
		await expect.poll(async () => (await this.emails()).length).toBeGreaterThanOrEqual(number);
		const html = (await this.emails())[number - 1];
		expect(html).not.toMatch(/href|http/);
		return html.match(/>(\d{10})</)![1];
	}

	/** The server sends one email each minute at most. */
	letAMinutePass = () => sql(`update auth.users set confirmation_sent_at = confirmation_sent_at - interval '1 minute', recovery_sent_at = recovery_sent_at - interval '1 minute' where email = '${this.email}'`);

	/** What the server holds about this person in one table. */
	count = async (table: string, column = "owner_id"): Promise<number> =>
		Number(await sql(`select count(*) from ${table} where ${column} in (select id from auth.users where email = '${this.email}')`));
}

/** The server asks for a token of Cloudflare's check for robots. This script gives a new one each time, and nobody sees a box. */
async function fakeRobotCheck(context: BrowserContext): Promise<void> {
	await context.exposeFunction("robotToken", () => ask(`${stack!.google}/robot-token`, {}));
	await context.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({
		contentType: "text/javascript",
		body: `window.turnstile = { remove() {}, render(element, options) { robotToken().then(options.callback); return "id"; } };`,
	}));
}

/** One browser of one person, with its own log and login. */
export type Device = { page: Page; context: BrowserContext; problems: string[] };

interface Fixtures {
	site: string;
	/** Opens the app in a new browser and says that the person is 18 or over. */
	device: (options?: Parameters<Browser["newContext"]>[0]) => Promise<Page>;
}

export const test = base.extend<Fixtures>({
	// Playwright reads this pattern, so it must be here.
	site: async ({}, use) => {
		const site = await serveSite(folderOf("accounts"), { server: stack! });
		await use(site.url);
		site.close();
	},
	device: async ({ browser, contextOptions, site }, use) => {
		const open: { context: BrowserContext; problems: string[] }[] = [];
		await use(async (options) => {
			const context = await browser.newContext({ ...contextOptions, ...options });
			await fakeRobotCheck(context);
			const page = await context.newPage();
			open.push({ context, problems: watch(page) });
			await openApp(page, site);
			return page;
		});
		for (const { context, problems } of open) {
			expect(problems).toEqual([]);
			await context.close();
		}
	},
});
test.skip(!stack, "Start tests/app/stack.sh first");

export async function openSignIn(page: Page): Promise<void> {
	await expect(signUpPage(page)).toBeVisible();
	await tap(page, /^(Sign up|Sign in again)$/);
	await expect(heading(page, "Nothing is sent until you continue.")).toBeVisible();
}

export async function fillEmail(page: Page, { email, password }: Person): Promise<void> {
	await top(page).getByLabel("Email").fill(email);
	await top(page).getByLabel("Password", { exact: true }).fill(password);
}

export async function saveName(page: Page, name: string): Promise<void> {
	await expect(heading(page, "Your name")).toBeVisible();
	await top(page).getByLabel("Name", { exact: true }).fill(name);
	await tap(page, "Save name");
}

/** Waits until every change in this browser is on the server. */
export async function backedUp(page: Page): Promise<void> {
	await openTab(page, "Settings");
	await expect(top(page).getByText("Backed up", { exact: true })).toBeVisible({ timeout: 30_000 });
}

export async function signUp(page: Page, person: Person): Promise<void> {
	await openSignIn(page);
	await tap(page, "Continue with email");
	await fillEmail(page, person);
	await tap(page, "Create account");
	await top(page).getByLabel("Code").fill(await person.code());
	await tap(page, "Confirm the code");
	await saveName(page, person.name);
	await backedUp(page);
}

export async function signIn(page: Page, person: Person): Promise<void> {
	await openSignIn(page);
	await tap(page, "Continue with email");
	if (await button(page, "I already have an account").isVisible()) await tap(page, "I already have an account");
	await fillEmail(page, person);
	await tap(page, "Sign in");
}

/** Google's page is fake: it signs the person in at once. Everything that the app does before and after it is real. */
export async function fakeGoogle(page: Page, person: Person, { says = "yes" }: { says?: "yes" | "no" } = {}): Promise<URL[]> {
	const pages: URL[] = [];
	await page.context().route("https://accounts.google.com/**", async (route) => {
		const asked = new URL(route.request().url());
		pages.push(asked);
		const { searchParams } = asked;
		const answer = new URLSearchParams({ state: searchParams.get("state")! });
		if (says === "no") answer.set("error", "access_denied");
		else {
			const { idToken } = JSON.parse(await ask(`${stack!.google}/login`, { provider: "google", sub: person.id, email: person.email, name: person.name, nonce: searchParams.get("nonce"), alone: true }));
			answer.set("id_token", idToken);
		}
		await route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(`${searchParams.get("redirect_uri")}#${answer}`)})</script>` });
	});
	return pages;
}

/** The app ignores a mouse that only just arrived on the page. A person is slower than a test. */
export async function tapOnPurpose(page: Page, name: string | RegExp): Promise<void> {
	await button(page, name).hover();
	await page.waitForTimeout(700);
	await tap(page, name);
}

/** Makes a link on one page, and accepts it on the other, as in two different homes. */
export async function befriend(inviter: Page, friend: Page, site: string): Promise<void> {
	const link = await invite(inviter);
	expect(link).toMatch(new RegExp(`^${site}/i/#[0-9a-f]{32}$`));
	await friend.goto(link);
	await friend.getByRole("link", { name: "Accept in the browser" }).click();
	await tapOnPurpose(friend, "Add friend");
	await expect(heading(friend, /^You and .* are friends$/)).toBeVisible();
	await tap(friend, "Done");
	await openTab(inviter, "Home");
	await refresh(inviter);
}

export async function invite(page: Page): Promise<string> {
	// The clipboard of a test browser needs a permission that only Chromium has.
	await page.evaluate(() => { Object.defineProperty(navigator, "share", { value: undefined }); Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => { (window as unknown as { copied: string }).copied = text; } } }); });
	await openTab(page, "Friends");
	await tap(page, "Invite a friend");
	await tap(page, "Create a link");
	await tap(page, "Copy the link");
	await expect(top(page).getByText("The link is copied.")).toBeVisible();
	const link = await page.evaluate(() => (window as unknown as { copied: string }).copied);
	await tap(page, "Done");
	return link;
}

/** The app asks the server again when a person comes back to it. */
export const refresh = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
