// Writes the finished site to dist. Run: node build.mjs
//
// The pages in public/ can use two things:
//   {{NAME}}                                       a value from settings.txt
//   <!-- if NAME --> A <!-- else --> B <!-- end --> A, or B if the value is empty or "none"
// Other HTML comments are notes for us, so they are left out of the finished site.
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain, readSettings } from "./settings.mjs";

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHTML = (text) => text.replace(/[&<>"']/g, (char) => entities[char]);
const escapeJSON = (text) => JSON.stringify(text).slice(1, -1);

const longDate = (date) =>
	new Date(date).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

export function render(text, settings, escape = escapeHTML) {
	const value = (name) => {
		if (!Object.hasOwn(settings, name)) throw new Error(`{{${name}}} is not in settings.txt`);
		return name.endsWith("_DATE") || name === "LAST_UPDATED" ? longDate(settings[name]) : settings[name];
	};
	// The values go in last and in one pass, so text inside a value is never treated as part of the page.
	return text
		.replace(/[ \t]*<!-- if ([A-Z_]+) -->\n?([^]*?)[ \t]*<!-- else -->\n?([^]*?)[ \t]*<!-- end -->\n?/g,
			(_, name, yes, no) => ["", "none"].includes(value(name)) ? no : yes)
		.replace(/<!--[^]*?-->\n?/g, "")
		.replace(/\{\{(\w+)\}\}/g, (_, name) => escape(value(name)));
}

function build() {
	const settings = readSettings();
	const source = fileURLToPath(new URL("public", import.meta.url));
	const output = fileURLToPath(new URL("dist", import.meta.url));
	const rendered = readdirSync(source, { recursive: true })
		.filter((path) => /\.(html|xml)$|robots\.txt$|apple-app-site-association$/.test(path))
		.map((path) => [path, render(
			readFileSync(join(source, path), "utf8"), settings, path.endsWith("association") ? escapeJSON : escapeHTML
		)]);
	rmSync(output, { recursive: true, force: true });
	cpSync(source, output, { recursive: true, filter: (path) => !path.endsWith(".DS_Store") });
	for (const [path, text] of rendered) writeFileSync(join(output, path), text);
	console.log(`Built dist for ${settings.DOMAIN}`);
}

if (isMain(import.meta.url)) {
	try {
		build();
	} catch (error) {
		// An old site must not be deployed by mistake.
		rmSync(new URL("dist", import.meta.url), { recursive: true, force: true });
		console.error(error.message);
		process.exit(1);
	}
}
