// Reads and checks settings.txt. To print one value: node src/settings.ts DOMAIN
import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** True if this file was started directly. The real path matters when a folder is a symbolic link. */
export const isMain = (url: string) => !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(url);

const reservedDomain = /(^|\.)(example\.(com|net|org)|example|test|invalid|localhost|local|internal|lan)$/;

function domainProblem(value: string): string | undefined {
	if (/^[a-z]+:\/\/|\//i.test(value)) return "must be only the domain, without https:// and without a path";
	if (value !== value.toLowerCase()) return "must use lowercase letters";
	const labels = value.split(".");
	const valid = value.length <= 253 && labels.length > 1
		&& labels.every((label) => /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(label))
		&& /^([a-z]{2,}|xn--[a-z0-9-]+)$/.test(labels.at(-1)!);
	if (!valid) return "is not a domain. It must look like name.com";
	if (reservedDomain.test(value)) return "is a sample domain that nobody can own";
}

function emailProblem(value: string): string | undefined {
	const parts = value.split("@");
	if (parts.length !== 2 || !/^[A-Za-z0-9_+-]+(\.[A-Za-z0-9_+-]+)*$/.test(parts[0]) || parts[0].length > 64) return "is not an email address";
	if (domainProblem(parts[1].toLowerCase())) return "does not have a real domain after the @";
}

function teamProblem(value: string): string | undefined {
	if (!/^[A-Z0-9]{10}$/.test(value)) return "must have exactly 10 capital letters and digits";
	const isSample = ["ABCDE12345", "A1B2C3D4E5", "9JA89QQLNQ"].includes(value)
		|| ["0123456789012345678", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"].some((row) => row.includes(value))
		|| new Set(value).size < 4;
	if (isSample) return "is a sample, not a real team ID";
}

function dateProblem(value: string): string | undefined {
	const date = new Date(`${value}T00:00:00Z`);
	const isReal = /^20\d\d-\d\d-\d\d$/.test(value) && !isNaN(date.getTime()) && date.toISOString().startsWith(value);
	if (!isReal) return "must be a real date, such as 2027-01-31";
}

function updateDateProblem(value: string): string | undefined {
	// One extra day, because the owner's date can be ahead of UTC.
	return dateProblem(value) ?? (new Date(value).getTime() > Date.now() + 86_400_000 ? "is in the future" : undefined);
}

function keyProblem(value: string): string | undefined {
	// Everyone can read the web app, so a secret key here would open the whole database.
	if (/^sb_secret_/.test(value)) return "is the secret key. Never put it in a file. Use the publishable key, and replace the secret one in Supabase";
	if (!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(value)) return "must be the publishable key, which starts with sb_publishable_";
}

const durationProblem = (value: string) =>
	/^[1-9]\d* (hour|day|week|month|year)s?$/.test(value) ? undefined : "must be a length of time, such as 7 days";
const textProblem = (max: number, min = 1) => (value: string) =>
	value.length < min ? "is too short" : value.length > max ? `is longer than ${max} characters` : undefined;

const rules = {
	APP_NAME: textProblem(30), // the App Store allows 30
	DOMAIN: domainProblem,
	PAGES_PROJECT: (value: string) => /^[a-z0-9]([a-z0-9-]{0,56}[a-z0-9])?$/.test(value)
		? undefined : "must have only lowercase letters, digits, and dashes, up to 58",
	APPLE_TEAM_ID: teamProblem,
	LEGAL_NAME: textProblem(200, 2),
	CONTACT_EMAIL: emailProblem,
	CONTACT_LINK: (value: string) => /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/issues$/.test(value)
		? undefined : "must look like https://github.com/<owner>/<repository>/issues",
	POSTAL_ADDRESS: textProblem(300, 10),
	HOST: (value: string) => ["Cloudflare", "Vercel"].includes(value) ? undefined : "must be Cloudflare or Vercel",
	EFFECTIVE_DATE: dateProblem,
	LAST_UPDATED: updateDateProblem,
	HOSTING_REGION: textProblem(100, 2),
	LOG_RETENTION: durationProblem,
	BACKUP_RETENTION: (value: string) => value === "none" ? undefined : durationProblem(value)?.concat(", or none"),
	APP_STORE_LINK: (value: string) => /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([\w%.-]+\/)?id\d{6,}$/.test(value)
		? undefined : "must look like https://apps.apple.com/app/id1234567890",
	SUPABASE_URL: (value: string) => /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(value) ? undefined : "must look like https://<project>.supabase.co, without a path",
	SUPABASE_KEY: keyProblem,
	EMAIL_SIGN_IN: (value: string) => ["on", "off"].includes(value) ? undefined : "must be on or off",
	WORKS_OFFLINE: (value: string) => ["on", "off"].includes(value) ? undefined : "must be on or off",
	GOOGLE_WEB_CLIENT_ID: (value: string) => /^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/.test(value)
		? undefined : "must end with .apps.googleusercontent.com",
	TURNSTILE_SITE_KEY: (value: string) => /^0x[A-Za-z0-9_-]{20,}$/.test(value) ? undefined : "must be a site key, which starts with 0x. The ones that start with 1x, 2x, or 3x are only for tests",
} satisfies Record<string, (value: string) => string | undefined>;

export type Name = keyof typeof rules;
export type Settings = Record<Name, string>;
/** These can stay empty if CONTACT_LINK says where people can reach us. */
const contacts: string[] = ["CONTACT_EMAIL", "POSTAL_ADDRESS"];
const optional: string[] = ["APPLE_TEAM_ID", "APP_STORE_LINK", "CONTACT_LINK", "HOST", "GOOGLE_WEB_CLIENT_ID", "TURNSTILE_SITE_KEY"];
const placeholder = /\[\[|\{\{|\b(todo|tbd|fixme|placeholder|lorem|xxx+)\b|^<[^<>]*>$/i;

/** Returns the values, and a message for each problem. */
export function parseSettings(text: string): { values: Settings; problems: string[] } {
	const values: Partial<Settings> = {};
	const problems: string[] = [];
	text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((line, index) => {
		if (!line.trim() || line.trimStart().startsWith("#")) return;
		const [, name, value] = line.match(/^\s*([A-Z_]+)\s*=(.*)$/) ?? [];
		if (!name) problems.push(`Line ${index + 1} is not in the form NAME = value`);
		else if (!Object.hasOwn(rules, name)) problems.push(`${name} on line ${index + 1} is not a known setting`);
		else if (Object.hasOwn(values, name)) problems.push(`${name} is there twice`);
		else values[name as Name] = value.trim();
	});
	for (const [name, check] of Object.entries(rules) as [Name, (value: string) => string | undefined][]) {
		const value = values[name] ??= "";
		if (!value) {
			if (!optional.includes(name) && !(contacts.includes(name) && values.CONTACT_LINK)) problems.push(`${name} is missing`);
			continue;
		}
		// Hidden characters can reverse or hide text on the page.
		const problem = /\p{C}/u.test(value) ? "has a hidden or control character"
			: placeholder.test(value) ? "still looks like a placeholder"
			: check(value);
		if (problem) problems.push(`${name} ${problem}`);
	}
	// Without the check, a robot could ask the server which email addresses have an account.
	if (values.EMAIL_SIGN_IN === "on" && !values.TURNSTILE_SITE_KEY) problems.push("TURNSTILE_SITE_KEY is missing. EMAIL_SIGN_IN = on needs the check for robots");
	return { values: values as Settings, problems };
}

export function readSettings(text = readFileSync(resolve("settings.txt"), "utf8"), allowProblems = false): Settings {
	const { values, problems } = parseSettings(text);
	if (allowProblems) {
		for (const name of Object.keys(values) as Name[]) {
			if (!optional.includes(name)) values[name] ||= name.endsWith("_DATE") || name === "LAST_UPDATED" ? "2026-01-01" : `(${name})`;
		}
		return values;
	}
	if (problems.length) {
		throw new Error(`The site is not ready. Fix these in settings.txt:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
	}
	return values;
}

/** False if there is no way to sign in. The web app then works without accounts, and never contacts the server. */
export const hasAccounts = (settings: Settings) => settings.EMAIL_SIGN_IN === "on" || settings.GOOGLE_WEB_CLIENT_ID !== "";

if (isMain(import.meta.url)) {
	process.chdir(resolve(import.meta.dirname, ".."));
	console.log(readSettings()[process.argv[2] as Name]);
}
