// Friends, against a complete Supabase. See stack.sh.
import type { Page } from "@playwright/test";
import { button, expect, heading, logPoop, openTab, tap, top } from "./app.ts";
import { Person, backedUp, befriend, fakeGoogle, invite, refresh, saveName, signUp, sql, tapOnPurpose, test } from "./people.ts";

const card = (page: Page, friend: Person) => top(page).getByRole("link", { name: new RegExp(friend.name) });

test("two people see at each level only what the other one chose", async ({ device, site }) => {
	test.slow();
	const [alex, bo] = [new Person("Alex"), new Person("Bo")];
	const [alexs, bos] = [await device(), await device()];
	await Promise.all([signUp(alexs, alex), signUp(bos, bo)]);
	await befriend(alexs, bos, site);
	await openTab(bos, "Friends");
	await expect(card(bos, alex)).toContainText("Nothing logged yet");
	await logPoop(alexs, { shape: "Soft blobs", size: "Large", color: "Green" });
	await tapSymptom(alexs);
	await backedUp(alexs);
	await openTab(alexs, "Friends");
	await card(alexs, bo).click();

	const levels: [level: string, card: RegExp, detail: string | null][] = [
		["Times", /\d+:\d\d\s[AP]M1×/, null],
		["Times and details", /\d+:\d\d\s[AP]M1×/, "Soft blobs, large, green"],
		["Yes or no", /Pooped today$/, null],
		["Nothing", /Not sharing$/, null],
	];
	for (const [level, words, detail] of levels) {
		const row = top(alexs).getByRole("button", { name: new RegExp(`^${level} ${bo.name} sees`) });
		await row.click();
		await expect(row).toHaveAttribute("aria-pressed", "true");
		await expect(row).toBeEnabled();
		await refresh(bos);
		await expect(card(bos, alex)).toContainText(words);
		await card(bos, alex).click();
		if (detail) await expect(top(bos).getByText(detail)).toBeVisible();
		else await expect(top(bos).getByText("Soft blobs")).toHaveCount(0);
		await expect(top(bos).getByText(/fever/i)).toHaveCount(0);
		await openTab(bos, "Friends");
	}

	// A pause looks the same as "Nothing".
	const times = top(alexs).getByRole("button", { name: new RegExp(`^Times ${bo.name} sees`) });
	await times.click();
	await expect(times).toHaveAttribute("aria-pressed", "true");
	await refresh(bos);
	await expect(card(bos, alex)).toContainText("1×");
	await openTab(alexs, "Settings");
	await top(alexs).getByRole("switch", { name: "Pause sharing" }).click();
	await expect(top(alexs).getByText("Sharing is paused. All friends see “Not sharing”, and they are not told why.")).toBeVisible();
	await refresh(bos);
	await expect(card(bos, alex)).toContainText("Not sharing");
	await openTab(alexs, "Friends");
	await expect(top(alexs).getByText("Sharing is paused. You can change this in Settings.")).toBeVisible();
	await openTab(alexs, "Settings");
	await top(alexs).getByRole("switch", { name: "Pause sharing" }).click();
	await expect(top(alexs).getByText("Sharing is on. Each friend sees what you chose for them.")).toBeVisible();
});

async function tapSymptom(page: Page): Promise<void> {
	await tap(page, "Log symptoms only");
	await tap(page, "Fever");
	await tap(page, "Save check-in");
	await tap(page, "Done");
}

test("a click right after the mouse arrived shares nothing, and a finger works at once", async ({ device, site }) => {
	test.slow();
	const [alex, bo] = [new Person("Alex"), new Person("Bo")];
	const [alexs, bos] = [await device(), await device()];
	await Promise.all([signUp(alexs, alex), signUp(bos, bo)]);
	// Another website can close its own window between the two clicks of a double click. The mouse then arrives here with the second one.
	const open = async (path: string) => { await alexs.goto("about:blank"); await alexs.goto(`${site}/app/#/${path}`); };
	await open(`invite/${(await invite(bos)).split("#")[1]}`);
	await tap(alexs, "Add friend");
	await alexs.waitForTimeout(1000);
	await expect(button(alexs, "Add friend")).toBeEnabled();
	expect(await alex.count("friend_links")).toBe(0);
	await button(alexs, "Add friend").tap();
	await expect(heading(alexs, `You and ${bo.name} are friends`)).toBeVisible();

	const boID = (await sql(`select id from auth.users where email = '${bo.email}'`)).trim();
	const level = () => sql(`select level from friend_links where viewer_id = '${boID}'`);
	await open(`friends/${boID}`);
	const details = button(alexs, /^Times and details/);
	await details.click();
	await alexs.waitForTimeout(1000);
	expect(await level()).toBe("times");
	await details.click();
	await expect(details).toHaveAttribute("aria-pressed", "true");
	expect(await level()).toBe("details");

	await openTab(alexs, "Settings");
	const pause = top(alexs).getByRole("switch", { name: "Pause sharing" });
	await pause.click();
	await expect(pause).toBeChecked();
	await open("settings");
	await pause.click();
	await alexs.waitForTimeout(1000);
	await expect(pause).toBeChecked();
	expect(await sql(`select sharing_paused from profiles where id = (select id from auth.users where email = '${alex.email}')`)).toBe("t");
	await pause.focus();
	await alexs.keyboard.press("Space");
	await expect(pause).not.toBeChecked();
});

test("report, block, and unblock", async ({ device, site }) => {
	test.slow();
	const [alex, bo] = [new Person("Alex"), new Person("Bo")];
	const [alexs, bos] = [await device(), await device()];
	await Promise.all([signUp(alexs, alex), signUp(bos, bo)]);
	await befriend(alexs, bos, site);
	await openTab(alexs, "Friends");
	await card(alexs, bo).click();
	await tap(alexs, "Block");
	await tap(alexs, "Report first");
	await expect(button(alexs, "Send report")).toBeDisabled();
	await top(alexs).getByLabel("What happened?").fill("  Rude <b>name</b>  ");
	await tap(alexs, "Send report");
	await expect(heading(alexs, "Report sent")).toBeVisible();
	expect(await sql(`select reason from reports where reported_name = '${bo.name}'`)).toBe("Rude <b>name</b>");
	await tap(alexs, `Block ${bo.name} too`);
	await tap(alexs, "Block");
	await expect(top(alexs).getByText("Send a private link to someone you trust. You choose what they see.")).toBeVisible();
	await alexs.waitForTimeout(500);
	expect(alexs.url()).toBe(`${site}/app/#/friends`);
	await openTab(bos, "Friends");
	await refresh(bos);
	await expect(card(bos, alex)).toBeHidden();

	// A blocked person's link gives the same answer as a used one.
	const link = await invite(bos);
	await alexs.goto(link);
	await alexs.getByRole("link", { name: "Accept in the browser" }).click();
	await tapOnPurpose(alexs, "Add friend");
	await expect(heading(alexs, "This invite does not work")).toBeVisible();
	await tap(alexs, "Done");

	await openTab(alexs, "Settings");
	await top(alexs).getByRole("link", { name: "Blocked people" }).click();
	await tap(alexs, new RegExp(bo.name));
	await tap(alexs, "Unblock");
	await expect(heading(alexs, "Nobody is blocked")).toBeVisible();
	await alexs.goto(link);
	await alexs.getByRole("link", { name: "Accept in the browser" }).click();
	await tapOnPurpose(alexs, "Add friend");
	await expect(heading(alexs, `You and ${bo.name} are friends`)).toBeVisible();
	await tap(alexs, "Done");

	await openTab(alexs, "Friends");
	await card(alexs, bo).click();
	await tap(alexs, "Remove friend");
	await tap(alexs, "Remove friend");
	await expect(card(alexs, bo)).toBeHidden();
	await refresh(bos);
	await expect(card(bos, alex)).toBeHidden();
});

test("an invite waits for a sign-up with Google, works once, and leaves no code behind", async ({ device, site }) => {
	const [alex, bo] = [new Person("Alex"), new Person("Bo")];
	const [alexs, bos] = [await device(), await device()];
	await signUp(alexs, alex);
	const link = await invite(alexs);
	const code = link.split("#")[1];
	await fakeGoogle(bos, bo);
	await bos.goto(link);
	await bos.getByRole("link", { name: "Accept in the browser" }).click();
	await expect(heading(bos, "Share with a friend?")).toBeVisible();
	expect(bos.url()).toBe(`${site}/app/`);
	// Most people with an invite are new here. Someone with an account finds the way in on the next page.
	await tap(bos, "Sign up");
	await expect(heading(bos, "Sign up")).toBeVisible();
	await expect(button(bos, "I already have an account")).toBeVisible();
	await tap(bos, "Continue with Google");
	await saveName(bos, bo.name);
	await tapOnPurpose(bos, "Add friend");
	await expect(heading(bos, `You and ${alex.name} are friends`)).toBeVisible();
	await tap(bos, "Done");
	const left = await bos.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]));
	expect(left).not.toContain(code);

	const third = await device();
	await signUp(third, new Person("Cy"));
	await third.goto(link);
	await third.getByRole("link", { name: "Accept in the browser" }).click();
	await tapOnPurpose(third, "Add friend");
	await expect(heading(third, "This invite does not work")).toBeVisible();
});

test("friends stay on the screen while there is no connection", async ({ device, site }) => {
	const [alex, bo] = [new Person("Alex"), new Person("Bo")];
	const [alexs, bos] = [await device(), await device()];
	await Promise.all([signUp(alexs, alex), signUp(bos, bo)]);
	await befriend(alexs, bos, site);
	await openTab(bos, "Friends");
	await expect(card(bos, alex)).toBeVisible();
	await bos.context().setOffline(true);
	await refresh(bos);
	await expect(top(bos).getByText(/^No connection\. Last updated: /)).toBeVisible();
	await card(bos, alex).click();
	await top(bos).getByRole("button", { name: /^Times and details/ }).click();
	await expect(top(bos).getByText(/The change was not confirmed\. .* may still see this level: Times/)).toBeVisible();
	await bos.context().setOffline(false);
});
