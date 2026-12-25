// Reads and checks settings.txt. To print one value: node settings.mjs DOMAIN
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** True if this file was started directly. The real path matters when a folder is a symbolic link. */
export const isMain = (url) => !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(url);

const reservedDomain = /(^|\.)(example\.(com|net|org)|example|test|invalid|localhost|local|internal|lan)$/;

function domainProblem(value) {
	if (/^[a-z]+:\/\/|\//i.test(value)) return "must be only the domain, without https:// and without a path";
	if (value !== value.toLowerCase()) return "must use lowercase letters";
	const labels = value.split(".");
	const valid = value.length <= 253 && labels.length > 1
		&& labels.every((label) => /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(label))
		&& /^([a-z]{2,}|xn--[a-z0-9-]+)$/.test(labels.at(-1));
	if (!valid) return "is not a domain. It must look like name.com";
	if (reservedDomain.test(value)) return "is a sample domain that nobody can own";
}

function emailProblem(value) {
	const parts = value.split("@");
	if (parts.length !== 2 || !/^[A-Za-z0-9_+-]+(\.[A-Za-z0-9_+-]+)*$/.test(parts[0]) || parts[0].length > 64) return "is not an email address";
	if (domainProblem(parts[1].toLowerCase())) return "does not have a real domain after the @";
}

function teamProblem(value) {
	if (!/^[A-Z0-9]{10}$/.test(value)) return "must have exactly 10 capital letters and digits";
	const isSample = ["ABCDE12345", "A1B2C3D4E5", "9JA89QQLNQ"].includes(value)
		|| ["0123456789012345678", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"].some((row) => row.includes(value))
		|| new Set(value).size < 4;
	if (isSample) return "is a sample, not a real team ID";
}

function dateProblem(value) {
	const date = new Date(`${value}T00:00:00Z`);
	const isReal = /^20\d\d-\d\d-\d\d$/.test(value) && !isNaN(date) && date.toISOString().startsWith(value);
	if (!isReal) return "must be a real date, such as 2027-01-31";
}

function updateDateProblem(value) {
	// One extra day, because the owner's date can be ahead of UTC.
	return dateProblem(value) ?? (new Date(value) > Date.now() + 86_400_000 ? "is in the future" : undefined);
}

const durationProblem = (value) =>
	/^[1-9]\d* (hour|day|week|month|year)s?$/.test(value) ? undefined : "must be a length of time, such as 7 days";
const textProblem = (max, min = 1) => (value) =>
	value.length < min ? "is too short" : value.length > max ? `is longer than ${max} characters` : undefined;

const rules = {
	APP_NAME: textProblem(30), // the App Store allows 30
	DOMAIN: domainProblem,
	PAGES_PROJECT: (value) => /^[a-z0-9]([a-z0-9-]{0,56}[a-z0-9])?$/.test(value)
		? undefined : "must have only lowercase letters, digits, and dashes, up to 58",
	APPLE_TEAM_ID: teamProblem,
	LEGAL_NAME: textProblem(200, 2),
	CONTACT_EMAIL: emailProblem,
	POSTAL_ADDRESS: textProblem(300, 10),
	EFFECTIVE_DATE: dateProblem,
	LAST_UPDATED: updateDateProblem,
	HOSTING_REGION: textProblem(100, 2),
	LOG_RETENTION: durationProblem,
	BACKUP_RETENTION: (value) => value === "none" ? undefined : durationProblem(value)?.concat(", or none"),
	APP_STORE_LINK: (value) => /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([\w%.-]+\/)?id\d{6,}$/.test(value)
		? undefined : "must look like https://apps.apple.com/app/id1234567890",
};
const optional = ["APP_STORE_LINK"];
const placeholder = /\[\[|\{\{|\b(todo|tbd|fixme|placeholder|lorem|xxx+)\b|^<[^<>]*>$/i;

/** Returns the values, and a message for each problem. */
export function parseSettings(text) {
	const values = {};
	const problems = [];
	text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((line, index) => {
		if (!line.trim() || line.trimStart().startsWith("#")) return;
		const [, name, value] = line.match(/^\s*([A-Z_]+)\s*=(.*)$/) ?? [];
		if (!name) problems.push(`Line ${index + 1} is not in the form NAME = value`);
		else if (!Object.hasOwn(rules, name)) problems.push(`${name} on line ${index + 1} is not a known setting`);
		else if (Object.hasOwn(values, name)) problems.push(`${name} is there twice`);
		else values[name] = value.trim();
	});
	for (const [name, check] of Object.entries(rules)) {
		const value = values[name] ??= "";
		if (!value) {
			if (!optional.includes(name)) problems.push(`${name} is missing`);
			continue;
		}
		// Hidden characters can reverse or hide text on the page.
		const problem = /\p{C}/u.test(value) ? "has a hidden or control character"
			: placeholder.test(value) ? "still looks like a placeholder"
			: check(value);
		if (problem) problems.push(`${name} ${problem}`);
	}
	return { values, problems };
}

export function readSettings() {
	const { values, problems } = parseSettings(readFileSync(new URL("settings.txt", import.meta.url), "utf8"));
	if (problems.length) {
		throw new Error(`The site is not ready. Fix these in settings.txt:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
	}
	return values;
}

if (isMain(import.meta.url)) {
	console.log(readSettings()[process.argv[2]]);
}
