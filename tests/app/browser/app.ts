// What the browser tests share: a website with the built app, and the steps that a person takes.
import { type BrowserContext, type Page, test as base, expect } from "@playwright/test";
import { serveSite } from "../site.mjs";
import { folderOf, type sites } from "./build.ts";

export { expect };

export const test = base.extend<{ siteName: keyof typeof sites; site: string }>({
	siteName: ["accounts", { option: true }],
	site: async ({ siteName }, use) => {
		const site = await serveSite(folderOf(siteName));
		await use(site.url);
		site.close();
	},
	page: async ({ page }, use) => {
		const problems = watch(page);
		await use(page);
		expect(problems).toEqual([]);
	},
});

/** Collects what the browser complains about, such as a broken security rule or an error in the code. */
export function watch(page: Page): string[] {
	const problems: string[] = [];
	page.on("pageerror", (error) => problems.push(error.message));
	page.on("console", (message) => {
		// Tests cut the connection on purpose, Playwright says that it allows no worker, and WebKit notes that it knows the page of Google.
		if (["error", "warning"].includes(message.type()) && !/Failed to (load resource|fetch)|Load failed|access control checks|blocked by Playwright|Quirk/.test(message.text())) problems.push(message.text());
	});
	return problems;
}

/** What a person can use now: the dialog on top, or the page if there is none. */
export const top = (page: Page) => page.locator("main, dialog").last();
export const button = (page: Page, name: string | RegExp) => top(page).getByRole("button", { name, exact: typeof name === "string" });
export const tap = (page: Page, name: string | RegExp) => button(page, name).click();
export const heading = (page: Page, name: string | RegExp) => top(page).getByRole("heading", { name, exact: typeof name === "string" });
export const openTab = (page: Page, name: string) => page.getByRole("navigation", { name: "Tabs" }).getByRole("link", { name }).click();

export async function openApp(page: Page, site: string, age = "18 or over"): Promise<void> {
	await page.goto(`${site}/app/`);
	await tap(page, age);
}

/** A log from before the account: someone from 13 to 17 has no account, and then turns 18. It ends on the page to sign up. */
export async function logBeforeSignUp(page: Page, log?: Parameters<typeof logPoop>[1]): Promise<void> {
	await tap(page, "Change your age");
	await tap(page, "13 to 17");
	await logPoop(page, log);
	await openTab(page, "Settings");
	await tap(page, "I am 18 or over now");
	await tap(page, "18 or over");
	await expect(signUpPage(page)).toBeVisible();
}

/** The app opens only after this page. */
export const signUpPage = (page: Page) => page.getByRole("heading", { name: /^(Sign up to start|Welcome back!)$/ });

/** After a sign-out that deletes the log here. This button comes back only when the log is gone. */
export const isErased = (page: Page) => expect(button(page, "Change your age")).toBeVisible({ timeout: 3000 });

/** The three questions, from the first one. */
export async function answer(page: Page, shape: string, size: string, color: string): Promise<void> {
	await tap(page, new RegExp(`^${shape}\\.`));
	await tap(page, size);
	await tap(page, color);
}

export async function logPoop(page: Page, { shape = "Smooth snake", size = "Medium", color = "Brown" } = {}): Promise<void> {
	await openTab(page, "Home");
	await button(page, /^(Yes, log it!|Log a poop|Log another)$/).click();
	await answer(page, shape, size, color);
	await tap(page, "Done");
}

/** Loads the page again, but only after the history knows how many dialogs are open. That happens a moment after one opens or closes. */
export async function reload(page: Page): Promise<void> {
	await expect.poll(() => page.evaluate(() => (history.state?.dialogs ?? 0) === document.querySelectorAll("dialog").length)).toBe(true);
	await page.reload();
}

/** Everything that this browser keeps for the website, as text. */
export const kept = (context: BrowserContext): Promise<string> => context.storageState({ indexedDB: true }).then((state) => JSON.stringify(state));
