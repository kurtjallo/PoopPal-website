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

/** A log from an older version, which needed no account. It ends on the page to sign up. */
export async function logBeforeSignUp(page: Page, { shape = 4, size = "medium", color = "brown" } = {}): Promise<void> {
	await expect(signUpPage(page)).toBeVisible();
	await page.evaluate((poop) => new Promise<void>((done, fail) => {
		const open = indexedDB.open("pooppal");
		open.onsuccess = () => {
			const work = open.result.transaction("entries", "readwrite");
			const now = new Date();
			const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
			work.objectStore("entries").put({ id: crypto.randomUUID(), kind: "poop", occurred_at: now.toISOString(), local_day: day, ...poop, color_cause: null, symptoms: [] });
			work.oncomplete = () => { open.result.close(); done(); };
			work.onerror = () => fail(work.error);
		};
	}), { shape, size, color });
	await reload(page);
	await expect(button(page, "Export your log")).toBeEnabled();
}

/** The app opens only after this page. */
export const signUpPage = (page: Page) => page.getByRole("heading", { name: /^(Sign up to start|Welcome back!)$/ });

/** After a sign-out that deletes the log here. It must be gone almost at once, because the tab can close. */
export async function isErased(page: Page): Promise<void> {
	await expect(signUpPage(page)).toBeVisible({ timeout: 3000 });
	await expect.poll(() => kept(page.context()), { timeout: 3000 }).not.toContain("occurred_at");
}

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

/** Waits until the history knows how many dialogs are open. That happens a moment after one opens or closes, and going back then would undo a new address. */
export const settled = (page: Page): Promise<void> =>
	expect.poll(() => page.evaluate(() => (history.state?.dialogs ?? 0) === document.querySelectorAll("dialog").length)).toBe(true);

export async function reload(page: Page, options?: Parameters<Page["reload"]>[0]): Promise<void> {
	await settled(page);
	await page.reload(options);
}

/** Everything that this browser keeps for the website, as text. */
export const kept = (context: BrowserContext): Promise<string> => context.storageState({ indexedDB: true }).then((state) => JSON.stringify(state));
