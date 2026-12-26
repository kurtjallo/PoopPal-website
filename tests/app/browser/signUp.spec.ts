// Nobody can use the app without an account. Nothing here needs a server.
import type { Page } from "@playwright/test";
import { button, expect, heading, kept, logBeforeSignUp, openApp, reload, tap, test, top } from "./app.ts";

test.use({ siteName: "robotCheck" });

const tabs = (page: Page) => page.getByRole("navigation", { name: "Tabs" });

test("an adult sees only the page to sign up, at every address and after a refresh", async ({ page, site }) => {
	await openApp(page, site);
	await expect(heading(page, "Sign up to start")).toBeFocused();
	await expect(page).toHaveTitle("Sign up – PoopPal");
	for (const route of ["/", "/tracker", "/tracker/patterns", "/friends", "/settings", "/settings/account"]) {
		await page.goto(`${site}/app/#${route}`);
		await reload(page);
		await expect(heading(page, "Sign up to start")).toBeVisible();
		await expect(tabs(page)).toHaveCount(0);
		await expect(page.getByRole("button", { name: /log it|Log a poop|Add a poop/ })).toHaveCount(0);
	}
});

test("the consent comes first, and closing it leads back to the page to sign up", async ({ page, site }) => {
	await openApp(page, site);
	await tap(page, "Sign up");
	await expect(heading(page, "Sign up")).toBeFocused();
	await expect(heading(page, "Nothing is sent until you continue.")).toBeVisible();
	await expect(button(page, "I already have an account")).toBeInViewport();
	await tap(page, "Continue with email");
	await expect(heading(page, "New account")).toBeVisible();
	await tap(page, "Back");
	await tap(page, "Not now");
	await expect(heading(page, "Sign up to start")).toBeVisible();
	await tap(page, "I already have an account");
	await expect(heading(page, "Sign in")).toBeVisible();
	await tap(page, "Continue with email");
	await expect(heading(page, "Sign in")).toBeVisible();
	await expect(button(page, "Forgot password")).toBeVisible();
	await tap(page, "Back");
	await page.keyboard.press("Escape");
	await expect(heading(page, "Sign up to start")).toBeVisible();
	await expect(tabs(page)).toHaveCount(0);
});

test("a log from before waits for the account, and can be exported", async ({ page, site, context }) => {
	await openApp(page, site);
	await expect(button(page, "Export your log")).toHaveCount(0);
	await logBeforeSignUp(page);
	await expect(top(page).getByText("The log in this browser joins your account when you sign in.")).toBeVisible();
	await expect(button(page, "Export your log")).toBeEnabled();
	expect(await kept(context)).toContain("occurred_at");
});

test("nobody under 18 gets in, also after an answer from an older version", async ({ page, site }) => {
	await openApp(page, site, "Under 18");
	await expect(heading(page, "PoopPal is for people who are 18 or over")).toBeFocused();
	await expect(tabs(page)).toHaveCount(0);
	await page.evaluate(() => localStorage.setItem("pooppal.ageGroup", "teen"));
	for (const route of ["/", "/tracker", "/settings"]) {
		await page.goto(`${site}/app/#${route}`);
		await reload(page);
		await expect(heading(page, "How old are you?")).toBeVisible();
		await expect(page.getByRole("button")).toHaveText(["18 or over", "Under 18"]);
		await expect(tabs(page)).toHaveCount(0);
	}
	await tap(page, "18 or over");
	await expect(heading(page, "Sign up to start")).toBeVisible();
});

test("the page to sign up fits on every screen, also with text at 200%", async ({ page, site }) => {
	await openApp(page, site);
	await logBeforeSignUp(page);
	for (const [width, height, text] of [[320, 640, "100%"], [197, 380, "100%"], [1360, 780, "100%"], [390, 844, "200%"]] as const) {
		await page.setViewportSize({ width, height });
		const found = await page.evaluate((text) => {
			document.documentElement.style.fontSize = text;
			const tooSmall = [...document.querySelectorAll<HTMLElement>("main button")].filter((element) => element.getBoundingClientRect().height < 44).map(({ textContent }) => textContent);
			return { overflow: document.documentElement.scrollWidth - innerWidth, tooSmall };
		}, text);
		expect(found.overflow, `${width}`).toBeLessThanOrEqual(0);
		expect(found.tooSmall).toEqual([]);
	}
});
