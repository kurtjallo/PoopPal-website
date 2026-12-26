// The code of an invite on its way from the link to the web app, before anyone signs in.
import { expect, heading, openApp, reload, tap, test } from "./app.ts";

test.use({ siteName: "robotCheck" });

test("the code of an invite is in only one address, and the app forgets where it came from", async ({ page, site }) => {
	const code = "c0de".repeat(8);
	const addresses: string[] = [];
	page.on("framenavigated", (frame) => addresses.push(frame.url()));
	await openApp(page, site);
	await page.goto(`${site}/i/#${code}`);
	const accept = page.getByRole("link", { name: "Accept in the browser" });
	// For a new tab, which cannot read what this tab keeps.
	await expect(accept).toHaveAttribute("href", `/app/#/invite/${code}`);
	await accept.click();
	await expect(heading(page, "Share with a friend?")).toBeVisible();
	expect(addresses.filter((address) => address.includes(code))).toEqual([`${site}/i/#${code}`]);
	expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]))).not.toContain(code);
	await reload(page);
	await expect(heading(page, "Did you poop today?")).toBeVisible();
	await page.goto("about:blank");
	await page.goto(`${site}/app/#/invite/${code}`);
	await expect(heading(page, "Share with a friend?")).toBeVisible();
	await tap(page, "Sign up");
	await expect(heading(page, "Sign up")).toBeVisible();
});
