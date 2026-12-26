// Browser tests of the web app. See "Test the web app" in the README.
import { defineConfig, devices } from "@playwright/test";

const phone = { viewport: { width: 393, height: 760 }, locale: "en-US", timezoneId: "America/New_York" };

export default defineConfig({
	testDir: "tests/app/browser",
	globalSetup: "./tests/app/browser/build.ts",
	fullyParallel: true,
	workers: process.env.CI ? 2 : undefined,
	forbidOnly: !!process.env.CI,
	timeout: 60_000,
	expect: { timeout: 15_000 },
	reporter: "line",
	outputDir: ".cache/browser-tests",
	// In WebKit, the fake answers of a test do not reach a page with a worker, and it would ask the real Google or Cloudflare.
	// So only offline.spec.ts allows one, and it uses no such answers.
	use: { actionTimeout: 15_000, serviceWorkers: "block" },
	projects: [
		{ name: "chromium", use: { ...devices["Desktop Chrome"], ...phone, hasTouch: true } },
		{ name: "webkit", use: { ...devices["Desktop Safari"], ...phone, hasTouch: true } },
	],
});
