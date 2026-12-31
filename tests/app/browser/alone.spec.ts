// The log in one browser, without any server.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { answer, button, expect, heading, kept, logPoop, openApp, openTab, reload, settled, tap, test, top } from "./app.ts";

test.use({ siteName: "alone" });

test("a first log takes three taps, and survives a refresh", async ({ page, site }) => {
	await page.goto(`${site}/app/`);
	await expect(heading(page, "Welcome to PoopPal!")).toBeVisible();
	await tap(page, "18 or over");
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	await tap(page, "Yes, log it!");
	await expect(heading(page, "What did it look like?")).toBeFocused();
	await expect(page.getByRole("progressbar", { name: "Question 1 of 3" })).toBeVisible();
	await answer(page, "Smooth snake", "Medium", "Brown");
	await expect(heading(page, "Logged!")).toBeFocused();
	await expect(page.getByRole("button", { name: /^Sign up/ })).toHaveCount(0);
	await tap(page, "Done");
	await expect(heading(page, "1 time today!")).toBeVisible();
	// Says it once.
	await expect(heading(page, "Your log is only in this browser")).toBeVisible();
	await tap(page, "OK");
	await expect(page.getByRole("button", { name: /^Sign up/ })).toHaveCount(0);
	await reload(page);
	await expect(heading(page, "1 time today!")).toBeVisible();
	await expect(heading(page, "Your log is only in this browser")).toBeHidden();
	await expect(button(page, /Smooth snake, medium, brown/)).toBeVisible();
});

test("two quick taps on the last answer make one log", async ({ page, site }) => {
	await openApp(page, site);
	await tap(page, "Yes, log it!");
	await tap(page, /^Mushy\./);
	await tap(page, "Large");
	await button(page, "Brown").evaluate((element: HTMLElement) => { element.click(); element.click(); });
	await expect(heading(page, "Logged!")).toBeVisible();
	await tap(page, "Done");
	await expect(heading(page, "1 time today!")).toBeVisible();
});

test("\"Not yet\" closes the question until tomorrow", async ({ page, site, context }) => {
	await page.clock.install({ time: new Date("2026-06-10T15:00:00-04:00") });
	await openApp(page, site);
	await tap(page, "Not yet");
	await expect(heading(page, "No rush!")).toBeVisible();
	await expect.poll(() => kept(context)).toContain("notYetDay");
	await reload(page);
	await expect(heading(page, "No rush!")).toBeVisible();
	await page.clock.runFor(1000);
	await page.clock.fastForward("10:00:00");
	await expect(heading(page, "Did you poop today?")).toBeVisible();
});

test("the Back button of the browser goes back one question, and then closes the log", async ({ page, site }) => {
	await openApp(page, site);
	await tap(page, "Yes, log it!");
	await tap(page, /^Mushy\./);
	await expect(heading(page, "How big was it?")).toBeVisible();
	await page.goBack();
	await expect(heading(page, "What did it look like?")).toBeVisible();
	await expect(button(page, /^Mushy\./)).toHaveAttribute("aria-pressed", "true");
	await page.goBack();
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	await openTab(page, "Settings");
	await page.goBack();
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	await tap(page, "Yes, log it!");
	await page.keyboard.press("Escape");
	await expect(heading(page, "What did it look like?")).toBeHidden();
});

test("a red or black poop is saved on a calm page, without a question, advice, or the celebration", async ({ page, site }) => {
	await openApp(page, site);
	for (const [color, count] of [["Red", "1 time today"], ["Black", "2 times today"]]) {
		await button(page, /^(Yes, log it!|Log another)$/).click();
		await answer(page, "Smooth snake", "Medium", color);
		await expect(heading(page, "Logged!")).toBeFocused();
		await expect(page.locator("dialog img")).toHaveCount(0);
		await expect(page.locator("dialog").getByRole("button", { name: /symptom|blood|know/i })).toHaveCount(0);
		await tap(page, "Done");
		await expect(heading(page, count)).toBeVisible();
		await expect(page.locator("main img")).toHaveCount(0);
	}
	await expect(page.getByText(/symptom|emergency|health information/i)).toHaveCount(0);
});

test("the period switch changes the capybara, stays after a refresh, and does not make a red poop a party", async ({ page, site }) => {
	const asked: string[] = [];
	page.on("request", (request) => asked.push(new URL(request.url()).pathname));
	await openApp(page, site);
	await tap(page, "Yes, log it!");
	await answer(page, "Mushy", "Small", "Brown");
	const picture = page.locator("dialog img:visible");
	const period = top(page).getByRole("switch", { name: /^On my period/ });
	await expect(period).not.toBeChecked();
	await expect(picture).toHaveAttribute("src", "/pictures/celebrating.webp");
	// Every log asks the website for both pictures, so the switch tells it nothing.
	await expect.poll(() => asked).toContain("/pictures/cozy.webp");
	await expect.poll(() => page.locator("dialog img").evaluateAll((all) => all.map((image) => (image as HTMLImageElement).naturalWidth > 0))).toEqual([true, true]);
	const before = asked.length;
	await period.click();
	await expect(period).toBeChecked();
	await expect(picture).toHaveAttribute("src", "/pictures/cozy.webp");
	expect(asked.slice(before)).toEqual([]);
	await tap(page, "Done");
	await reload(page);
	await tap(page, /Mushy, small, brown.*On my period/s);
	// An edit keeps it.
	await answer(page, "Liquid", "Small", "Red");
	await expect(heading(page, "Changes saved")).toBeVisible();
	await expect(period).toBeChecked();
	await expect(page.locator("dialog img")).toHaveCount(0);
	await period.click();
	await expect(period).not.toBeChecked();
	await tap(page, "Done");
	await expect(button(page, /Liquid, small, red/)).toBeVisible();
	await expect(page.getByText("On my period")).toHaveCount(0);
});

test("a period check-in without any poop says what the comparison needs", async ({ page, site }) => {
	await openApp(page, site);
	await logPoop(page);
	await page.evaluate(() => new Promise<void>((done, fail) => {
		const open = indexedDB.open("pooppal");
		open.onsuccess = () => {
			const work = open.result.transaction("entries", "readwrite");
			const entries = work.objectStore("entries");
			const all = entries.getAll();
			all.onsuccess = () => entries.put({ ...all.result[0], kind: "check_in", shape: null, size: null, color: null, symptoms: ["mild_pain"], on_period: true });
			work.oncomplete = () => { open.result.close(); done(); };
			work.onerror = () => fail(work.error);
		};
	}));
	await settled(page);
	await page.goto(`${site}/app/#/tracker/patterns`);
	await reload(page);
	await expect(top(page).getByText("Shows after a poop on 3 more period days and 3 other days.")).toBeVisible();
});

test("patterns compare period days with other days", async ({ page, site }) => {
	await openApp(page, site);
	await logPoop(page);
	const patterns = async () => { await openTab(page, "Tracker"); await top(page).getByRole("link", { name: /patterns|usually|rhythm/i }).click(); };
	await patterns();
	await expect(heading(page, "Your patterns")).toBeVisible();
	await expect(page.getByText("On your period")).toHaveCount(0);
	// Period days 0 to 2 have two mushy poops, and days 5 to 8 have one smooth snake.
	await page.evaluate(() => new Promise<void>((done, fail) => {
		const open = indexedDB.open("pooppal");
		open.onsuccess = () => {
			const work = open.result.transaction("entries", "readwrite");
			const entries = work.objectStore("entries");
			entries.clear();
			for (const [ago, count, shape, on_period] of [[0, 2, 6, true], [1, 2, 6, true], [2, 2, 6, true], [5, 1, 4, false], [6, 1, 4, false], [7, 1, 4, false], [8, 1, 4, false]] as const) {
				for (let index = 0; index < count; index++) {
					const time = new Date(Date.now() - ago * 86_400_000 - index);
					const day = [time.getFullYear(), time.getMonth() + 1, time.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
					entries.put({ id: crypto.randomUUID(), kind: "poop", occurred_at: time.toISOString(), local_day: day, shape, size: "medium", color: "brown", color_cause: null, symptoms: [], on_period });
				}
			}
			work.oncomplete = () => { open.result.close(); done(); };
			work.onerror = () => fail(work.error);
		};
	}));
	await reload(page);
	await expect(heading(page, "On your period")).toBeVisible();
	await expect(top(page).locator(".comparison")).toContainText(/Period days2\.0 poops a day.*Mushy.*Other days1\.0 poops a day.*Smooth snake/);
});

test("a log with symptoms from an older version still opens, and keeps them after an edit", async ({ page, site, context }) => {
	await page.clock.install({ time: new Date("2026-06-10T15:00:00-04:00") });
	await openApp(page, site);
	await logPoop(page);
	// As the older version saved them: one poop with a symptom, and one check-in.
	await page.evaluate(async () => {
		for (const { name } of await indexedDB.databases()) {
			const database = await new Promise<IDBDatabase>((done) => { const open = indexedDB.open(name!); open.onsuccess = () => done(open.result); });
			for (const table of [...database.objectStoreNames]) {
				const store = database.transaction(table, "readwrite").objectStore(table);
				const rows = await new Promise<any[]>((done) => { const all = store.getAll(); all.onsuccess = () => done(all.result); });
				for (const row of rows) {
					const text = JSON.stringify(row);
					if (!text.includes('"symptoms":[]')) continue;
					const old = JSON.parse(text.replace('"symptoms":[]', '"symptoms":["fever"]'));
					const checkIn = JSON.parse(JSON.stringify(old).replaceAll(/"id":"[0-9a-f-]{36}"/g, `"id":"${crypto.randomUUID()}"`).replace('"kind":"poop"', '"kind":"check_in"')
						.replace(/"shape":\d/, '"shape":null').replace(/"size":"\w+"/, '"size":null').replace(/"color":"\w+"/, '"color":null'));
					store.put(old, ...(store.keyPath === null ? [old.id] : []));
					store.put(checkIn, ...(store.keyPath === null ? [checkIn.id] : []));
				}
			}
			database.close();
		}
	});
	await reload(page);
	await openTab(page, "Tracker");
	await expect(button(page, "Today, Wednesday, June 10, 1 poop, 1 check-in")).toBeVisible();
	await expect(top(page).getByText("Check-in, 3:00")).toBeVisible();
	await expect(button(page, /^Delete the log from/)).toHaveCount(2);
	await tap(page, /Smooth snake, medium, brown Fever/);
	await answer(page, "Pebbles", "Small", "Brown");
	await expect(button(page, /Pebbles, small, brown Fever/)).toBeVisible();
	expect(await kept(context)).toContain("fever");
});

test("the time and the answers can change after the log", async ({ page, site }) => {
	await page.clock.install({ time: new Date("2026-06-10T15:00:00-04:00") });
	await openApp(page, site);
	await tap(page, "Yes, log it!");
	await answer(page, "Soft blobs", "Small", "Brown");
	await tap(page, /Soft blobs, small, brown\. Time: Today at 3:00/);
	await page.getByLabel("Time", { exact: true }).fill("2026-06-08T09:30");
	await tap(page, "Done");
	await expect(button(page, /Jun 8, 2026 at 9:30/)).toBeVisible();
	await tap(page, "Done");
	await expect(heading(page, "Did you poop today?")).toBeVisible();

	await openTab(page, "Tracker");
	await tap(page, "Monday, June 8, 1 poop");
	await tap(page, /^9:30/);
	await tap(page, /^Liquid\./);
	await tap(page, "Large");
	await tap(page, "Green");
	await expect(heading(page, "Changes saved")).toBeVisible();
	await tap(page, "Done");
	await expect(button(page, /Liquid, large, green/)).toBeVisible();
});

test("the calendar adds, shows, and deletes logs of past days", async ({ page, site }) => {
	await page.clock.install({ time: new Date("2026-06-10T15:00:00-04:00") });
	await openApp(page, site);
	await openTab(page, "Tracker");
	await expect(button(page, "Next month")).toBeDisabled();
	await expect(button(page, "Thursday, June 11")).toBeDisabled();
	await tap(page, "Previous month");
	await expect(heading(page, "May")).toBeVisible();
	await tap(page, "Friday, May 15");
	await tap(page, "Add a poop");
	await answer(page, "Pebbles", "Small", "Brown");
	await expect(button(page, /May 15, 2026 at 12:00/)).toBeVisible();
	await tap(page, "Done");
	await expect(button(page, "Friday, May 15, 1 poop")).toHaveAttribute("aria-pressed", "true");
	await tap(page, "Add a poop");
	await answer(page, "Mushy", "Large", "Green");
	await tap(page, "Done");
	await expect(button(page, "Friday, May 15, 2 poops")).toBeVisible();
	await button(page, /^Delete the log from/).first().click();
	await expect(page.getByText("You cannot undo this.")).toBeVisible();
	await tap(page, "Cancel");
	await expect(button(page, /^Delete the log from/)).toHaveCount(2);
	for (const left of [1, 0]) {
		await button(page, /^Delete the log from/).first().click();
		await tap(page, "Delete");
		await expect(button(page, /^Delete the log from/)).toHaveCount(left);
	}
	await reload(page);
	await tap(page, "Previous month");
	await expect(button(page, "Friday, May 15")).toBeVisible();
});

test("the patterns count, and their page survives a refresh", async ({ page, site }) => {
	await openApp(page, site);
	await openTab(page, "Tracker");
	await page.getByRole("link", { name: /Your rhythm shows after/ }).click();
	await expect(heading(page, "No poops logged yet")).toBeVisible();
	await logPoop(page);
	await logPoop(page, { shape: "Pebbles", size: "Small", color: "Green" });
	await settled(page);
	await page.goto(`${site}/app/#/tracker/patterns`);
	await reload(page);
	await expect(page.getByRole("img", { name: /Poops per day\. 2 poops since .* The highest bar is 2\./ })).toBeVisible();
	await tap(page, "12 weeks");
	await expect(page.getByRole("img", { name: /Poops per week\. 2 poops/ })).toBeVisible();
	await page.getByRole("link", { name: "Back" }).click();
	await expect(heading(page, "Tracker")).toBeVisible();
});

test("the export is a file with every log", async ({ page, site }) => {
	await openApp(page, site);
	await openTab(page, "Settings");
	await expect(button(page, "Export your log")).toBeDisabled();
	await logPoop(page, { shape: "Lumpy log" });
	await openTab(page, "Settings");
	// This test wants the download of a computer, and not the share sheet of a phone.
	await page.evaluate(() => { Object.defineProperty(navigator, "canShare", { value: undefined }); });
	// Some versions of WebKit write an underscore for a space.
	const [download] = await Promise.all([page.waitForEvent("download"), tap(page, "Export your log")]);
	expect(download.suggestedFilename()).toMatch(/^PoopPal[ _]log[ _]\d{4}-\d\d-\d\d\.csv$/);
	const lines = readFileSync(await download.path(), "utf8").split("\r\n");
	expect(lines[0]).toBe("Day,Time (America/New_York),Time (UTC),Kind,Shape type (1-7),Shape,Size,Color");
	expect(lines[1]).toMatch(/,poop,2,lumpy log,medium,brown$/);
	expect(lines).toHaveLength(3);
});

test("a site without a way to sign in promises no accounts and contacts nobody", async ({ page, site, context }) => {
	const outside: string[] = [];
	page.on("request", (request) => { if (!request.url().startsWith(site)) outside.push(request.url()); });
	await openApp(page, site);
	await logPoop(page);
	await openTab(page, "Friends");
	await expect(page.getByText("This version of the app cannot add friends yet.")).toBeVisible();
	await openTab(page, "Settings");
	await expect(page.getByText("Accounts are not available yet")).toBeVisible();
	await page.goto(`${site}/app/#/invite/0123abcd`);
	await reload(page);
	expect(outside).toEqual([]);
	expect(await kept(context)).not.toContain("0123abcd");
});

test("someone under 13 cannot open the app, and a teen gets only the log", async ({ page, site }) => {
	await page.goto(`${site}/app/`);
	await tap(page, "Under 13");
	await expect(heading(page, "PoopPal is for people who are 13 or over")).toBeVisible();
	await reload(page);
	await expect(button(page, "13 to 17")).toBeVisible();
	await tap(page, "13 to 17");
	await expect(page.getByRole("navigation").getByRole("link")).toHaveText(["Home", "Tracker", "Settings"]);
	await tap(page, "Yes, log it!");
	await answer(page, "Smooth snake", "Medium", "Red");
	await expect(heading(page, "Logged!")).toBeVisible();
	await tap(page, "Done");
	await expect(heading(page, "1 time today")).toBeVisible();
	await openTab(page, "Settings");
	await tap(page, "I am 18 or over now");
	await tap(page, "18 or over");
	await expect(page.getByRole("navigation").getByRole("link")).toHaveText(["Home", "Tracker", "Friends", "Settings"]);
});

test("two tabs show the same log", async ({ page, site, context }) => {
	await openApp(page, site);
	const other = await context.newPage();
	await other.goto(`${site}/app/`);
	await expect(heading(other, "Did you poop today?")).toBeVisible();
	await logPoop(page);
	await expect(heading(other, "1 time today!")).toBeVisible();
});

test("a log that does not save keeps the answers, and works at the next try", async ({ page, site }) => {
	await openApp(page, site);
	await page.evaluate(() => {
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); };
		Object.assign(window, { repair: () => { IDBObjectStore.prototype.put = put; } });
	});
	await tap(page, "Yes, log it!");
	await answer(page, "Mushy", "Large", "Brown");
	await expect(heading(page, "That did not save")).toBeVisible();
	await tap(page, "Try again");
	await expect(heading(page, "Still not saved")).toBeVisible();
	await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
	await tap(page, "Try again");
	await expect(heading(page, "Logged!")).toBeVisible();
	await expect(button(page, /Mushy, large, brown/)).toBeVisible();
});

/** Each save then takes this long, one after the other. The last value counts for all later ones. */
const slowSaves = (page: Page, delays: number[]) => page.evaluate((delays) => {
	const { set } = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete")!;
	Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
		set(this: IDBTransaction, run: (event: Event) => void) {
			const delay = this.mode === "readwrite" ? (delays.length > 1 ? delays.shift() : delays[0]) : 0;
			set!.call(this, (event: Event) => setTimeout(() => run(event), delay));
		},
	});
}, delays);

test("saves wait for each other, so a slow first one does not bring an old log back on the screen", async ({ page, site }) => {
	await page.clock.install({ time: new Date("2026-06-10T15:00:00-04:00") });
	await openApp(page, site);
	await tap(page, "Yes, log it!");
	await answer(page, "Smooth snake", "Medium", "Brown");
	await slowSaves(page, [600, 0]);
	for (const time of ["2026-06-10T09:30", "2026-06-10T10:45"]) {
		await tap(page, /Changes the time/);
		await page.getByLabel("Time", { exact: true }).fill(time);
		await tap(page, "Done");
	}
	await page.waitForTimeout(1000);
	await expect(button(page, /Today at 10:45/)).toBeVisible();
});

test("a log opens with the saved answers, also from a page that still shows the old ones", async ({ page, site }) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await openApp(page, site);
	await logPoop(page, { shape: "Pebbles" });
	await tap(page, /Pebbles/);
	await answer(page, "Mushy", "Large", "Green");
	await expect(heading(page, "Changes saved")).toBeVisible();
	// For a moment, Home still shows the log from before.
	const shown = await page.evaluate(async () => {
		[...document.querySelectorAll<HTMLElement>("dialog button")].find((element) => element.textContent === "Done")!.click();
		while (document.querySelector("dialog")) await new Promise((done) => setTimeout(done, 5));
		const card = document.querySelector<HTMLElement>("main .actions > .card.button")!;
		card.click();
		return card.textContent;
	});
	expect(shown).toMatch(/Pebbles/);
	await expect(button(page, /^Mushy\./)).toHaveAttribute("aria-pressed", "true");
});

test("each Escape goes back one question, also twice in a row", async ({ page, site }) => {
	await openApp(page, site);
	await tap(page, "Yes, log it!");
	await tap(page, /^Mushy\./);
	await tap(page, "Large");
	await expect(heading(page, "What color was it?")).toBeVisible();
	// No look at the page in between: for the browser, that would be a sign that a person did something else.
	for (let count = 0; count < 2; count++) {
		await page.keyboard.press("Escape");
		await page.waitForTimeout(300);
	}
	await expect(heading(page, "What did it look like?")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	// It still works for the next dialog.
	await tap(page, "Yes, log it!");
	await expect(heading(page, "What did it look like?")).toBeVisible();
});

test("Home follows the device to another time zone", async ({ browser, site, browserName }) => {
	test.skip(browserName !== "chromium", "Only Chromium can change the time zone of an open page");
	// A context without a time zone of its own.
	const context = await browser.newContext({ timezoneId: undefined });
	const page = await context.newPage();
	const device = await context.newCDPSession(page);
	await device.send("Emulation.setTimezoneOverride", { timezoneId: "America/New_York" });
	await page.clock.install({ time: new Date("2026-06-10T09:00:00-04:00") });
	await openApp(page, site);
	await logPoop(page);
	await expect(heading(page, "1 time today!")).toBeVisible();
	await page.clock.fastForward("04:00:00");
	await device.send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" });
	// In Tokyo it is June 11, 2:01.
	await page.clock.runFor(61_000);
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	await context.close();
});

test("the Tracker keeps the chosen day while the person visits another tab", async ({ page, site }) => {
	await page.clock.install({ time: new Date("2026-06-10T15:00:00-04:00") });
	await openApp(page, site);
	await openTab(page, "Tracker");
	await tap(page, "Previous month");
	await tap(page, "Friday, May 15");
	await openTab(page, "Home");
	await openTab(page, "Tracker");
	await expect(button(page, "Friday, May 15")).toHaveAttribute("aria-pressed", "true");
	await page.getByRole("link", { name: /Your rhythm shows after/ }).click();
	await page.getByRole("link", { name: "Back" }).click();
	await expect(button(page, "Friday, May 15")).toHaveAttribute("aria-pressed", "true");
	// A new day does not change it, and today still follows the clock.
	await tap(page, "Next month");
	await tap(page, "Today, Wednesday, June 10");
	await openTab(page, "Home");
	await page.clock.runFor(1000);
	await page.clock.fastForward("10:00:00");
	await openTab(page, "Tracker");
	await expect(button(page, "Today, Thursday, June 11")).toHaveAttribute("aria-pressed", "true");
});

test("a browser that saves no settings still opens the app, and the note about the log closes", async ({ page, site }) => {
	await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
	await openApp(page, site);
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	await logPoop(page);
	await expect(heading(page, "Your log is only in this browser")).toBeVisible();
	await tap(page, "OK");
	await expect(heading(page, "Your log is only in this browser")).toBeHidden();
});

test("a log that does not open says so, and deletes nothing", async ({ page, site }) => {
	await openApp(page, site);
	await logPoop(page);
	await page.addInitScript(() => { if (!sessionStorage.getItem("works")) IDBFactory.prototype.open = () => { throw new DOMException("broken", "UnknownError"); }; });
	await reload(page);
	await expect(heading(page, "Your log did not open")).toBeVisible();
	await page.evaluate(() => sessionStorage.setItem("works", "true"));
	await reload(page);
	await expect(heading(page, "1 time today!")).toBeVisible();
});

test("nothing is wider than the screen, also with text at 200%, and every target is large enough", async ({ page, site }) => {
	await openApp(page, site);
	await logPoop(page, { color: "Red" });
	for (const [width, height, text = "100%"] of [[320, 640], [197, 380], [1360, 780], [390, 844, "200%"]] as [number, number, string?][]) {
		await page.setViewportSize({ width, height });
		for (const route of ["/", "/tracker", "/tracker/patterns", "/friends", "/settings", "/settings/privacy"]) {
			await page.goto(`${site}/app/#${route}`);
			await expect(page.locator("main h1").first()).toBeAttached();
			await page.evaluate((text) => { document.documentElement.style.fontSize = text; }, text);
			const found = await page.evaluate(() => {
				const tooSmall = [...document.querySelectorAll<HTMLElement>("main button, main a, nav a")]
					.map((element) => ({ text: element.ariaLabel ?? element.textContent, box: element.getBoundingClientRect() }))
					.filter(({ box }) => box.height < 44 || (box.width < 44 && innerWidth > 319)).map(({ text, box }) => `${text} ${box.width}x${box.height}`);
				return { overflow: document.documentElement.scrollWidth - innerWidth, tooSmall };
			});
			expect(found.overflow, `${route} at ${width}, text at ${text}`).toBeLessThanOrEqual(0);
			expect(found.tooSmall.filter((text) => width >= 393 || !/^\w+day, |Today, |month/.test(text)), `${route} at ${width}`).toEqual([]);
		}
	}
});
