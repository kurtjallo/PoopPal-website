import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { headersFor } from "../check.ts";

/** Made-up values that pass every check. */
export const good = {
	APP_NAME: "Sample Pal", DOMAIN: "sample-pal.pages.dev", PAGES_PROJECT: "sample-pal", APPLE_TEAM_ID: "Q7RT2M9XKD",
	LEGAL_NAME: "Sample Owner", CONTACT_EMAIL: "support@sample-pal.pages.dev", POSTAL_ADDRESS: "1 Sample Street, Sample City",
	EFFECTIVE_DATE: "2026-02-01", LAST_UPDATED: "2026-01-31", HOSTING_REGION: "Sample Region",
	LOG_RETENTION: "7 days", BACKUP_RETENTION: "14 days", APP_STORE_LINK: "",
	SUPABASE_URL: "https://sampleprojectsamples.supabase.co", SUPABASE_KEY: "sb_publishable_sampleSampleSampleSample",
	EMAIL_SIGN_IN: "on", GOOGLE_WEB_CLIENT_ID: "123-test.apps.googleusercontent.com", TURNSTILE_SITE_KEY: "0x4sampleSampleSampleSample", WORKS_OFFLINE: "on",
};

export const settingsText = (values) => Object.entries(values).map(([name, value]) => `${name} = ${value}\n`).join("");

/** A copy of this folder with its own settings, so a test never touches the owner's files. */
export function copyWebsite(t, changes) {
	const folder = mkdtempSync(join(tmpdir(), "website-"));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	const original = fileURLToPath(new URL("..", import.meta.url));
	const skipped = ["dist", "node_modules", ".git", ".astro", ".cache", ".wrangler"].map((name) => join(original, name));
	cpSync(original, folder, { recursive: true, filter: (path) => !skipped.includes(path) });
	symlinkSync(join(original, "node_modules"), join(folder, "node_modules"));
	if (changes) writeFileSync(join(folder, "settings.txt"), settingsText({ ...good, ...changes }));
	return folder;
}

export const build = (folder) => spawnSync("node", [join(folder, "build.ts")], { encoding: "utf8" });

/** Serves a built site as Cloudflare does. `change` can break an answer: { path, status, headers, body }. */
export async function serve(t, folder, change = () => {}, port = 0) {
	const headers = readFileSync(join(folder, "_headers"), "utf8");
	const server = createServer((request, response) => {
		const path = request.url;
		const answer = { path, status: 200, headers: headersFor(path, headers) };
		try {
			answer.body = readFileSync(join(folder, path.endsWith("/") ? `${path}index.html` : path));
		} catch {
			answer.status = 404;
			answer.body = readFileSync(join(folder, "404.html"));
		}
		change(answer);
		response.writeHead(answer.status, answer.headers).end(answer.body);
	});
	await new Promise((done) => server.listen(port, "127.0.0.1", done));
	t.after(() => server.close());
	return `http://127.0.0.1:${server.address().port}`;
}
