// Accounts and backup, against a complete Supabase. See stack.sh.
import type { Page } from "@playwright/test";
import { button, expect, heading, isErased, kept, logBeforeSignUp, logPoop, openTab, reload, signUpPage, tap, top } from "./app.ts";
import { Person, backedUp, fakeGoogle, openSignIn, saveName, signIn, signUp, sql, stack, tapOnPurpose, test } from "./people.ts";

test("sign up with an email and a code, and get the log back in a second browser", async ({ device }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await logBeforeSignUp(page, { shape: 3, size: "large", color: "green" });
	await openSignIn(page);
	await expect(top(page).getByText("The log in this browser will be added to your account.")).toBeVisible();
	await tap(page, "Not now");
	await signUp(page, alex);
	await expect(top(page).getByText(alex.name)).toBeVisible();
	expect(await alex.count("entries")).toBe(1);

	const second = await device();
	await signIn(second, alex);
	await backedUp(second);
	await openTab(second, "Home");
	await expect(button(second, /Cracked log, large, green/)).toBeVisible();

	// An edit and a delete in one browser reach the other one.
	await tap(second, /Cracked log, large, green/);
	await tap(second, /^Liquid\./);
	await tap(second, "Small");
	await tap(second, "Brown");
	await top(second).getByRole("switch", { name: /^On my period/ }).click();
	await tap(second, "Done");
	await backedUp(second);
	await reload(page);
	await openTab(page, "Home");
	await expect(button(page, /Liquid, small, brown.*On my period/s)).toBeVisible();
	await openTab(page, "Tracker");
	await button(page, /^Delete the log from/).click();
	await tapOnPurpose(page, "Delete");
	await expect(button(page, /Liquid/)).toBeHidden();
	await backedUp(page);
	expect([await alex.count("entries"), await alex.count("deleted_entries")]).toEqual([0, 1]);
	await reload(second);
	await openTab(second, "Home");
	await expect(heading(second, "Did you poop today?")).toBeVisible();
});

test("Google signs in with one page, and leaves no token behind", async ({ device, site }) => {
	const [alex, page] = [new Person("Zoë"), await device()];
	const pages = await fakeGoogle(page, alex);
	await logBeforeSignUp(page);
	await openSignIn(page);
	await tap(page, "Continue with Google");
	await expect(heading(page, "Your name")).toBeVisible();
	await expect(top(page).getByLabel("Name", { exact: true })).toHaveValue(alex.name);
	expect(page.url()).toBe(`${site}/app/`);
	await tap(page, "Save name");
	await backedUp(page);
	expect(pages[0].searchParams.get("response_type")).toBe("id_token");
	expect(pages[0].searchParams.get("redirect_uri")).toBe(`${site}/app/`);
	expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
	expect(await alex.count("entries")).toBe(1);
	await top(page).getByRole("link", { name: new RegExp(alex.name) }).click();
	await expect(top(page).getByText("Signed in with Google")).toBeVisible();

	// After a sign-out, the answer of Google is gone, so the next person must sign in.
	await tap(page, "Sign out");
	await tap(page, "Sign out and keep the log here");
	await openSignIn(page);
	await page.waitForTimeout(1000);
	await expect(button(page, "Continue with Google")).toBeEnabled();
	await expect(heading(page, "Nothing is sent until you continue.")).toBeVisible();

	// The same Google Account in another browser asks nothing.
	const second = await device();
	await fakeGoogle(second, alex);
	await openSignIn(second);
	await tap(second, "Continue with Google");
	await backedUp(second);
	await openTab(second, "Home");
	await expect(heading(second, "1 time today!")).toBeVisible();
});

test("saying no on Google's page, or a stolen answer, signs nobody in", async ({ device, site }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await fakeGoogle(page, alex, { says: "no" });
	await openSignIn(page);
	await tap(page, "Continue with Google");
	await page.waitForURL(`${site}/app/`);
	await expect(heading(page, "Nothing is sent until you continue.")).toBeVisible();
	await expect(button(page, "Continue with Google")).toBeEnabled();
	await expect(heading(page, "Sign up")).toBeVisible();
	await page.goto("about:blank");
	await page.goto(`${site}/app/#state=${"0".repeat(64)}&id_token=e30.e30.e30`);
	await expect(heading(page, "That did not work")).toBeVisible();
	expect(page.url()).toBe(`${site}/app/`);
	await tap(page, "OK");
	expect(await alex.count("auth.identities", "user_id")).toBe(0);
});

test("nothing is saved on the server before the last step, and stopping leaves nobody signed in", async ({ device }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await logBeforeSignUp(page);
	await openSignIn(page);
	await tap(page, "Continue with email");
	await top(page).getByLabel("Email").fill(alex.email);
	await top(page).getByLabel("Password", { exact: true }).fill("1234567");
	await expect(button(page, "Create account")).toBeDisabled();
	await top(page).getByLabel("Password", { exact: true }).fill(alex.password);
	await tap(page, "Create account");
	await expect(button(page, /^Send a new code in \d+ s$/)).toBeDisabled();
	await top(page).getByLabel("Code").fill("0000000000");
	await tap(page, "Confirm the code");
	await expect(top(page).getByText("This code is wrong or too old.")).toBeVisible();
	await tap(page, "OK");
	await top(page).getByLabel("Code").fill(` ${await alex.code()} `);
	await tap(page, "Confirm the code");
	await expect(heading(page, "Your name")).toBeVisible();
	expect(await alex.count("entries")).toBe(0);
	await tap(page, "Not now");
	await expect(signUpPage(page)).toBeVisible();
	expect(await kept(page.context())).not.toContain("access_token");

	// The account exists now, so the same email and password ask only for the name.
	await signIn(page, alex);
	await saveName(page, alex.name);
	await backedUp(page);
	expect(await alex.count("entries")).toBe(1);
});

test("a wrong password, and a new password after it is forgotten", async ({ device }) => {
	const [alex, page, second] = [new Person("Alex"), await device(), await device()];
	await signUp(page, alex);
	await signIn(second, { ...alex, email: alex.email, password: "wrong password" } as Person);
	await expect(top(second).getByText("The email or the password is wrong.")).toBeVisible();
	await tap(second, "OK");
	await alex.letAMinutePass();
	await tap(second, "Forgot password");
	await expect(top(second).getByLabel("Email")).toHaveValue(alex.email);
	await tap(second, "Send the code");
	await expect(heading(second, "New password")).toBeVisible();
	await top(second).getByLabel("Code").fill(await alex.code(2));
	await top(second).getByLabel("New password").fill("a new password");
	await tap(second, "Save and sign in");
	await backedUp(second);
	const third = await device();
	await signIn(third, alex);
	await expect(top(third).getByText("The email or the password is wrong.")).toBeVisible();
	await tap(third, "OK");
	await top(third).getByLabel("Password", { exact: true }).fill("a new password");
	await tap(third, "Sign in");
	await backedUp(third);
});

test("a second sign-up with the same email does not say that the account exists, and changes nothing", async ({ device }) => {
	const [alex, page, second] = [new Person("Alex"), await device(), await device()];
	await signUp(page, alex);
	await openSignIn(second);
	await tap(second, "Continue with email");
	await top(second).getByLabel("Email").fill(alex.email);
	await top(second).getByLabel("Password", { exact: true }).fill("another password");
	await tap(second, "Create account");
	await expect(top(second).getByText("Check your email. If this address is new here, it gets a 10-digit code.")).toBeVisible();
	expect(await alex.emails()).toHaveLength(1);
	await tap(second, "I already have an account");
	await top(second).getByLabel("Password", { exact: true }).fill(alex.password);
	await tap(second, "Sign in");
	await backedUp(second);
});

test("with no connection the log keeps working, and the upload happens later", async ({ device }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await signUp(page, alex);
	await page.context().setOffline(true);
	await logPoop(page);
	await openTab(page, "Settings");
	await expect(top(page).getByText("Waiting for a connection")).toBeVisible();
	await top(page).getByRole("link", { name: new RegExp(alex.name) }).click();
	await expect(top(page).getByText("1 change is safe in this browser and will be sent later.")).toBeVisible();
	await page.context().setOffline(false);
	await backedUp(page);
	expect(await alex.count("entries")).toBe(1);
});

test("a lost answer leads to a second upload and no duplicate", async ({ device }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await signUp(page, alex);
	let uploads = 0;
	await page.route(`${stack!.url}/rest/v1/entries?on_conflict=**`, async (route) => {
		if (route.request().method() === "POST" && ++uploads === 1) {
			await route.fetch();
			await route.abort();
		} else await route.continue();
	});
	await logPoop(page);
	await expect.poll(() => alex.count("entries")).toBe(1);
	await openTab(page, "Settings");
	await expect(top(page).getByText("Waiting for a connection")).toBeVisible();
	await top(page).getByRole("link", { name: new RegExp(alex.name) }).click();
	await tap(page, "Back up now");
	await backedUp(page);
	expect(uploads).toBe(2);
	expect(await alex.count("entries")).toBe(1);
});

test("a log of more than one page comes back complete", async ({ device }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await signUp(page, alex);
	// 200 rows is the most that the server takes at once.
	for (let batch = 0; batch < 6; batch++) {
		await sql(`insert into entries (id, owner_id, kind, occurred_at, local_day, shape, size, color)
			select gen_random_uuid(), u.id, 'poop', now() - n * interval '1 hour', (now() - n * interval '1 hour')::date, 4, 'medium', 'brown'
			from auth.users u, generate_series(${batch * 200 + 1}, ${batch * 200 + 200}) n where u.email = '${alex.email}'`);
	}
	await reload(page);
	await expect.poll(() => page.evaluate(() => new Promise((done) => {
		const open = indexedDB.open("pooppal");
		open.onsuccess = () => {
			const count = open.result.transaction("entries").objectStore("entries").count();
			count.onsuccess = () => { open.result.close(); done(count.result); };
		};
	})), { timeout: 30_000 }).toBe(1200);
	await backedUp(page);
});

test("signing out keeps or deletes the log, and nobody else can take it", async ({ device }) => {
	const [alex, bo, page] = [new Person("Alex"), new Person("Bo"), await device()];
	await logBeforeSignUp(page);
	await signUp(page, alex);
	const signOut = async (choice: string) => {
		await top(page).getByRole("link", { name: /Backed up/ }).click();
		await tap(page, "Sign out");
		await tap(page, choice);
	};
	await signOut("Sign out and keep the log here");
	await expect(heading(page, "Welcome back!")).toBeVisible();
	await expect(button(page, "Sign up")).toBeHidden();
	// The next person at this computer cannot see or take the log.
	await expect(button(page, "Export your log")).toBeHidden();
	await expect(page.getByRole("navigation", { name: "Tabs" })).toBeHidden();

	// Bo uses the same browser.
	await openSignIn(page);
	await expect(top(page).getByText("You used email last time.")).toBeVisible();
	await tap(page, "Continue with email");
	await tap(page, "Create a new account");
	await top(page).getByLabel("Email").fill(bo.email);
	await top(page).getByLabel("Password", { exact: true }).fill(bo.password);
	await tap(page, "Create account");
	await top(page).getByLabel("Code").fill(await bo.code());
	await tap(page, "Confirm the code");
	await expect(heading(page, "Not your log")).toBeVisible();
	await expect(button(page, "Export your log")).toHaveCount(0);
	await tap(page, "Not now");
	await expect(heading(page, "Welcome back!")).toBeVisible();
	expect(await kept(page.context())).toContain("occurred_at");

	await signIn(page, bo);
	await expect(heading(page, "Not your log")).toBeVisible();
	await tap(page, "Delete the log in this browser and continue");
	await tap(page, "Delete the log");
	await saveName(page, bo.name);
	await backedUp(page);
	expect([await alex.count("entries"), await bo.count("entries")]).toEqual([1, 0]);
	await logPoop(page);
	await backedUp(page);
	await signOut("Sign out and delete the log here");
	await isErased(page);
	expect(await bo.count("entries")).toBe(1);
	expect(await kept(page.context())).not.toMatch(/occurred_at|access_token/);
});

/** From Settings, with the log of this browser too. */
async function signOutAndDelete(page: Page, person: Person): Promise<void> {
	await openTab(page, "Settings");
	await top(page).getByRole("link", { name: new RegExp(person.name) }).click();
	await tap(page, "Sign out");
	await tap(page, "Sign out and delete the log here");
}

test("on bad Wi-Fi, a tab that closes right after the sign-out leaves no login and no log, and other tabs know", async ({ device, site }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await logBeforeSignUp(page);
	await signUp(page, alex);
	const other = await page.context().newPage();
	await other.goto(`${site}/app/`);
	await expect(heading(other, "1 time today!")).toBeVisible();
	// No answer comes any more, and the upload of a new log waits for one.
	await page.context().route(`${stack!.url}/**`, () => {});
	await logPoop(page);
	await signOutAndDelete(page, alex);
	await isErased(page);
	await page.close();
	expect(await kept(other.context())).not.toMatch(/occurred_at|access_token/);
	await expect(signUpPage(other)).toBeVisible();
});

test("an expired login goes away at once too, with no connection", async ({ device }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await logBeforeSignUp(page);
	await signUp(page, alex);
	await page.evaluate(() => {
		const login = JSON.parse(localStorage.getItem("pooppal.login")!);
		localStorage.setItem("pooppal.login", JSON.stringify({ ...login, expires_at: 1 }));
	});
	await page.context().setOffline(true);
	await signOutAndDelete(page, alex);
	await isErased(page);
	expect(await kept(page.context())).not.toMatch(/occurred_at|access_token/);
});

test("Home says whose account gets the log, also to the next person at this computer", async ({ device, site }) => {
	const [eve, page] = [new Person("Eve"), await device()];
	await signUp(page, eve);
	const next = await page.context().newPage();
	await page.close();
	await next.goto(`${site}/app/`);
	await expect(top(next).getByText(`Your log goes to ${eve.name}'s account.`)).toBeVisible();
	await expect(button(next, "Sign up")).toBeHidden();
	await openTab(next, "Settings");
	await top(next).getByRole("link", { name: new RegExp(eve.name) }).click();
	await tap(next, "Sign out");
	await tapOnPurpose(next, "Sign out and delete the log here");
	await expect(signUpPage(next)).toBeVisible();
	await expect(top(next).getByText(/^Your log goes to/)).toBeHidden();
});

test("a tab that closes while the account is being deleted leaves nobody signed in", async ({ device, site }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await logBeforeSignUp(page);
	await signUp(page, alex);
	await tap(page, "Delete account");
	await expect(button(page, "Export your log")).toBeEnabled();
	await page.route("**/functions/v1/delete-account", () => {});
	await button(page, "Delete account").click();
	await tap(page, "Delete account");
	await expect.poll(() => kept(page.context()), { timeout: 3000 }).not.toContain("access_token");
	const next = await page.context().newPage();
	await page.close();
	await next.goto(`${site}/app/`);
	await expect(button(next, "Sign in again")).toBeVisible();
});

test("deleting the account removes it from the server, and the log here stays or goes", async ({ device }) => {
	const [alex, page, other] = [new Person("Alex"), await device(), await device()];
	await logBeforeSignUp(page);
	await signUp(page, alex);
	await signIn(other, alex);
	await backedUp(other);
	await tap(page, "Delete account");
	await expect(button(page, "Export your log")).toBeEnabled();
	await button(page, "Delete account").click();
	await tap(page, "Delete account");
	await expect(heading(page, "Deleted")).toBeVisible();
	expect(await sql(`select count(*) from auth.users where email = '${alex.email}'`)).toBe("0");
	await tap(page, "Keep the log in this browser");
	await expect(heading(page, "Sign up to start")).toBeVisible();
	await expect(button(page, "Export your log")).toBeEnabled();

	await reload(other);
	await expect(signUpPage(other)).toBeVisible();
	await expect(top(other).getByText("Your account was deleted.")).toBeVisible();

	// The log can join a new account.
	const bo = new Person("Bo");
	await signUp(page, bo);
	expect(await bo.count("entries")).toBe(1);
	await tap(page, "Delete account");
	await expect(button(page, "Export your log")).toBeEnabled();
	await button(page, "Delete account").click();
	await tap(page, "Delete account");
	await tap(page, "Delete the log in this browser");
	await expect(signUpPage(page)).toBeVisible();
	await expect(button(page, "Export your log")).toBeHidden();
	expect(await kept(page.context())).not.toMatch(/occurred_at|access_token/);
});

test("a name can change, hostile names are only text, and offensive ones are refused", async ({ device }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await signUp(page, alex);
	await top(page).getByRole("link", { name: new RegExp(alex.name) }).click();
	const change = async (name: string) => {
		await tap(page, "Change name");
		await top(page).getByLabel("Name", { exact: true }).fill(name);
	};
	await change("F.ü-c k");
	await tap(page, "Save name");
	await expect(top(page).getByText("This name is not allowed, because it has a word that can offend people.")).toBeVisible();
	await tap(page, "OK");
	await top(page).getByLabel("Name", { exact: true }).fill("x".repeat(31));
	await expect(top(page).getByText("Use at most 30 characters.")).toBeVisible();
	await expect(button(page, "Save name")).toBeDisabled();
	await tap(page, "Cancel");
	const hostile = `<img src=x onerror=1>&"'`;
	await change(`\u202E${hostile}`);
	await tap(page, "Save name");
	await expect(top(page).getByText(hostile, { exact: true })).toBeVisible();
	await expect(page.locator('img[src="x"]')).toHaveCount(0);
	expect(await sql(`select display_name from profiles where id in (select id from auth.users where email = '${alex.email}')`)).toBe(hostile);
});

test("someone under 18 cannot use the app, also with an answer or a login from before", async ({ device }) => {
	const [alex, page] = [new Person("Alex"), await device()];
	await signUp(page, alex);
	const calls: string[] = [];
	await page.evaluate(() => localStorage.setItem("pooppal.ageGroup", "teen"));
	page.on("request", (request) => { if (request.url().startsWith(stack!.url)) calls.push(new URL(request.url()).pathname); });
	await reload(page);
	await expect(heading(page, "How old are you?")).toBeVisible();
	await expect(button(page, "13 to 17")).toHaveCount(0);
	await tap(page, "Under 18");
	await expect(heading(page, "PoopPal is for people who are 18 or over")).toBeVisible();
	await expect.poll(() => kept(page.context())).not.toContain("access_token");
	await reload(page);
	await expect(heading(page, "How old are you?")).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Tabs" })).toHaveCount(0);
	expect(calls.filter((path) => path !== "/auth/v1/logout")).toEqual([]);
});
