// A quick look at the real website after each release: npm run smoke -- https://<domain>
// It creates no account and saves nothing on a server. The log that it saves stays in a temporary browser, which is gone at the end.
// check.ts compares every file and header with dist. This checks what a person needs: that the app opens, saves, and works offline.
import { type BrowserType, type Page, chromium, webkit } from "@playwright/test";

const site = (process.argv[2] ?? "").replace(/\/$/, "");
if (!/^https?:\/\/[^/]+$/.test(site)) {
	console.error("Give the address of the site, such as https://<domain>");
	process.exit(2);
}

let problems = 0;
async function step(name: string, run: () => Promise<unknown>): Promise<boolean> {
	try {
		await run();
		console.log(`ok     ${name}`);
		return true;
	} catch (error) {
		problems++;
		console.log(`WRONG  ${name}: ${(error as Error).message.split("\n")[0]}`);
		return false;
	}
}
function must(isRight: unknown, words: string): asserts isRight { if (!isRight) throw new Error(words); }
const get = (address: string, options: RequestInit = {}) => fetch(address, { redirect: "manual", signal: AbortSignal.timeout(15_000), ...options });

/** The settings that the page gives to the app. */
let config: Record<string, string> = {};
await step("the web app is there", async () => {
	const answer = await get(`${site}/app/`);
	must(answer.status === 200, `status ${answer.status}`);
	config = Object.fromEntries([...(await answer.text()).matchAll(/ data-([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
	must(config.url, "the page has no settings");
});
const [hasEmail, hasGoogle, isOffline] = [config.email === "on", !!config.google, !!config.build];

if (hasEmail || hasGoogle) {
	// Only questions, and none of them needs an account.
	const ask = (path: string, options: RequestInit = {}) => get(config.url + path, { ...options, headers: { apikey: config.key, origin: site, ...options.headers } });
	await step("the login service answers, and offers what the page offers", async () => {
		const answer = await ask("/auth/v1/settings");
		must(answer.ok, `status ${answer.status}`);
		const { disable_signup, external } = await answer.json();
		must(!disable_signup, "nobody can sign up on the server");
		must(!hasEmail || external?.email, "the sign-in with an email is off on the server");
		must(!hasGoogle || external?.google, "Google is off on the server");
	});
	await step("the database shows nothing to a stranger", async () => {
		const answer = await ask("/rest/v1/entries?select=id&limit=1");
		must([401, 403].includes(answer.status), `status ${answer.status}`);
	});
	for (const name of ["notify-friends", "delete-account"]) await step(`the function ${name} answers a browser`, async () => {
		const answer = await ask(`/functions/v1/${name}`, {
			method: "OPTIONS", headers: { "access-control-request-method": "POST", "access-control-request-headers": "authorization,apikey,content-type,x-client-info" },
		});
		must(answer.ok && ["*", site].includes(answer.headers.get("access-control-allow-origin") ?? ""), "deploy the newest version of it");
	});
}

async function openInBrowser(name: string, engine: BrowserType): Promise<void> {
	const browser = await engine.launch();
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
	let page = await context.newPage();
	const complaints: string[] = [];
	const listen = (page: Page) => {
		page.setDefaultTimeout(15_000);
		page.on("pageerror", ({ message }) => complaints.push(message));
		page.on("console", (message) => { if (message.type() === "error") complaints.push(message.text()); });
	};
	listen(page);
	const tap = (title: string | RegExp) => page.locator("main, dialog").last().getByRole("button", { name: title, exact: typeof title === "string" }).click();
	const see = (text: string | RegExp) => page.getByText(text).first().waitFor();
	const log = /Smooth snake, medium, brown/;

	const needsAccount = hasEmail || hasGoogle;
	/** What the app shows someone who comes back. This check creates no account, so it stops at the page to sign up. */
	const seeStart = () => needsAccount ? page.getByRole("heading", { name: "Sign up to start" }).waitFor() : page.getByRole("button", { name: /Smooth snake, medium, brown/ }).waitFor();

	const works = await step(`${name}: ${needsAccount ? "nobody gets in without an account" : "a log can be saved and read back"}`, async () => {
		await page.goto(`${site}/app/`);
		if (needsAccount) {
			await tap("Under 18");
			await see("PoopPal is for people who are 18 or over");
			await tap("Go back");
		}
		await tap("18 or over");
		if (!needsAccount) {
			await tap("Yes, log it!");
			await tap(/^Smooth snake\./);
			await tap("Medium");
			await tap("Brown");
			await see("Logged!");
			await tap("Done");
		}
		await page.goto("about:blank");
		await page.goto(`${site}/app/`);
		await seeStart();
		must(!needsAccount || await page.getByRole("navigation", { name: "Tabs" }).count() === 0, "the app opens without an account");
	});
	// Nothing after this can work.
	if (!works) return browser.close();
	await step(`${name}: ${needsAccount ? "an account is offered" : "no account is promised"}`, async () => {
		if (!needsAccount) {
			await page.goto(`${site}/app/#/settings`);
			return see("Accounts are not available yet");
		}
		await tap("Sign up");
		if (hasGoogle) await page.getByRole("button", { name: "Continue with Google" }).waitFor();
		if (!hasEmail) return;
		await tap("Continue with email");
		await page.getByRole("button", { name: "Create account" }).waitFor();
	});
	await step(`${name}: no errors on the page`, async () => must(complaints.length === 0, complaints[0]));
	if (isOffline) await step(`${name}: the app opens without a connection`, async () => {
		await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => {}), new Promise((_, fail) => setTimeout(() => fail(new Error("the files were not kept")), 30_000))]));
		await page.close();
		await context.setOffline(true);
		page = await context.newPage();
		await page.goto(`${site}/app/`);
		await seeStart();
	});
	await browser.close();
}
await Promise.all(([["Chromium", chromium], ["WebKit, as in Safari", webkit]] as const).map(([name, engine]) => openInBrowser(name, engine).catch(() => {
	problems++;
	console.log(`WRONG  ${name} did not start. Run: npx playwright install chromium webkit`);
})));
console.log(problems ? `\n${problems} of these are wrong. Look before you share the link.` : `\n${site} works.`);
process.exitCode = problems ? 1 : 0;
