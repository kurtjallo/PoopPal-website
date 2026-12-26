// The way to an account for someone who has none. Nothing here needs a server.
import type { Page } from "@playwright/test";
import { answer, button, expect, heading, logPoop, openApp, openTab, tap, test, top } from "./app.ts";

test.use({ siteName: "robotCheck" });

const signUp = (page: Page) => page.getByRole("button", { name: /^Sign up/ });

test("Home has a button to sign up, and it opens the consent first", async ({ page, site }) => {
	await openApp(page, site);
	await expect(top(page).getByText("Back up your log and add friends.")).toBeVisible();
	await tap(page, "Sign up");
	await expect(heading(page, "Sign up")).toBeFocused();
	await expect(heading(page, "Nothing is sent until you continue.")).toBeVisible();
	// Someone with an account finds the way in on the same page.
	await expect(button(page, "I already have an account")).toBeInViewport();
	await tap(page, "I already have an account");
	await expect(heading(page, "Sign in")).toBeVisible();
	await tap(page, "Back");
	await tap(page, "Continue with email");
	await expect(heading(page, "New account")).toBeVisible();
	await tap(page, "Back");
	await tap(page, "Not now");
	await tap(page, "Not yet");
	await expect(button(page, "Sign up")).toBeVisible();
	for (const tab of ["Tracker", "Friends", "Settings"]) {
		await openTab(page, tab);
		await expect(signUp(page)).toHaveCount(0);
	}
	await tap(page, /^Back up your log/);
	await expect(heading(page, "Backup")).toBeVisible();
});

test("the page after the first log offers it once, and one button at a time is enough on Home", async ({ page, site }) => {
	await openApp(page, site);
	await tap(page, "Yes, log it!");
	await answer(page, "Smooth snake", "Medium", "Brown");
	await expect(heading(page, "Logged!")).toBeVisible();
	await tap(page, "Sign up to back up your log");
	await expect(heading(page, "Sign up")).toBeVisible();
	await expect(heading(page, "Nothing is sent until you continue.")).toBeVisible();
	await tap(page, "Not now");
	await expect(heading(page, "1 time today!")).toBeVisible();
	await expect(heading(page, "Your log is only in this browser")).toBeVisible();
	await expect(signUp(page)).toHaveCount(1);
	await tap(page, "OK");
	await expect(signUp(page)).toHaveCount(1);
	await tap(page, "Log another");
	await answer(page, "Smooth snake", "Medium", "Brown");
	await expect(heading(page, "Logged!")).toBeVisible();
	await expect(top(page).getByRole("button", { name: /^Sign up/ })).toHaveCount(0);
});

test("it is never next to a question about a color or a health message", async ({ page, site }) => {
	await openApp(page, site);
	await tap(page, "Yes, log it!");
	await answer(page, "Smooth snake", "Medium", "Red");
	await expect(heading(page, "What could the red color be?")).toBeVisible();
	await expect(top(page).getByRole("button", { name: /^Sign up/ })).toHaveCount(0);
	await tap(page, "Done");
	await expect(heading(page, "What could the red color be?")).toBeVisible();
	await expect(signUp(page)).toHaveCount(0);
	await tap(page, /^It looked like blood/);
	await expect(heading(page, "Important health information")).toBeVisible();
	await expect(signUp(page)).toHaveCount(0);
});

test("someone from 13 to 17 never sees it", async ({ page, site }) => {
	await openApp(page, site, "13 to 17");
	await expect(signUp(page)).toHaveCount(0);
	await tap(page, "Yes, log it!");
	await answer(page, "Smooth snake", "Medium", "Brown");
	await expect(heading(page, "Logged!")).toBeVisible();
	await expect(signUp(page)).toHaveCount(0);
	await tap(page, "Done");
	await expect(heading(page, "1 time today!")).toBeVisible();
	await expect(signUp(page)).toHaveCount(0);
});
