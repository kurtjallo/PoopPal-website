// The check for robots, with a fake Cloudflare and a fake server. The local Supabase does not ask for it yet.
import type { Page } from "@playwright/test";
import { button, expect, heading, openApp, openTab, tap, test, top } from "./app.ts";

test.use({ siteName: "robotCheck" });

const address = "https://sampleprojectsamples.supabase.co";
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

/** `turnstile` is what Cloudflare's script does for each check. Returns the tokens that the server got. */
async function start(page: Page, site: string, turnstile: string): Promise<string[]> {
	const tokens: string[] = [];
	await page.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({
		contentType: "text/javascript",
		body: `let count = 0; window.turnstile = { remove() {}, render(element, options) { count++; ${turnstile}; return "id" } };`,
	}));
	await page.route(`${address}/**`, (route) => {
		if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
		tokens.push(route.request().postDataJSON().gotrue_meta_security.captcha_token);
		return route.fulfill({ status: 200, headers, json: { id: "0d3d7a3e-0000-4000-8000-000000000000", email: "a@people.example" } });
	});
	await openApp(page, site);
	await openTab(page, "Settings");
	await tap(page, /^Back up your log/);
	await expect(top(page).getByText("A company called Cloudflare first checks that you are not a robot.")).toBeVisible();
	await tap(page, "Continue with email");
	await top(page).getByLabel("Email").fill("a@people.example");
	await top(page).getByLabel("Password", { exact: true }).fill("a good password");
	await tap(page, "Create account");
	return tokens;
}

test("each call gets its own token, and most people see nothing", async ({ page, site }) => {
	const tokens = await start(page, site, "setTimeout(() => options.callback('token-' + count), 50)");
	await expect(heading(page, "Your code")).toBeVisible();
	await expect(top(page).getByText("Tap the box to continue")).toBeHidden();
	expect(tokens).toEqual(["token-1"]);
});

test("a person can tap the box, or cancel", async ({ page, site }) => {
	const tokens = await start(page, site, `
		options["before-interactive-callback"]();
		const box = document.createElement("button"); box.type = "button"; box.textContent = "I am a person"; box.onclick = () => options.callback("token-" + count); element.append(box)`);
	await expect(top(page).getByText("Tap the box to continue")).toBeVisible();
	await tap(page, "Cancel");
	await expect(top(page).getByText("Tap the box to continue")).toBeHidden();
	await expect(heading(page, "New account")).toBeVisible();
	expect(tokens).toEqual([]);
	await tap(page, "Create account");
	await tap(page, "I am a person");
	await expect(heading(page, "Your code")).toBeVisible();
	expect(tokens).toEqual(["token-2"]);
});

test("a check that fails says so, and sends nothing", async ({ page, site }) => {
	const tokens = await start(page, site, "setTimeout(options['error-callback'], 50)");
	await expect(top(page).getByText("We could not check that you are a person.")).toBeVisible();
	await tap(page, "OK");
	await expect(button(page, "Create account")).toBeEnabled();
	expect(tokens).toEqual([]);
});

test("a field keeps what someone types right after the page opens", async ({ page, site }) => {
	await openApp(page, site);
	await openTab(page, "Settings");
	await tap(page, /^Back up your log/);
	// In one step, so nothing can happen between the tap and the first letter.
	await button(page, "Continue with email").evaluate(async (element: HTMLElement) => {
		element.click();
		await Promise.resolve();
		let field: HTMLElement | null = null;
		while (!(field = document.querySelector<HTMLElement>("input[type=email]"))) await new Promise((done) => setTimeout(done, 0));
		field.focus();
	});
	await page.waitForTimeout(300);
	await expect(top(page).getByLabel("Email")).toBeFocused();
});
