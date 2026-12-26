// Compares a running site with dist. Run: node check.ts https://<domain>
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./src/settings.ts";

/** Reads our own _headers file: a path, then indented "Name: value" lines. A path can end with *, and "! Name" removes a header. */
export function headersFor(path: string, text: string) {
	const headers: Record<string, string> = {};
	let applies = false;
	for (const line of text.split("\n").filter((line) => line.trim())) {
		if (/^\S/.test(line)) {
			applies = line.endsWith("*") ? path.startsWith(line.slice(0, -1)) : path === line;
		} else if (applies) {
			const [, removed] = line.match(/^\s+! (.+)$/) ?? [];
			if (removed) {
				delete headers[removed.toLowerCase()];
				continue;
			}
			const [, name, value] = line.match(/^\s+([^:]+):\s*(.*)$/)!;
			const key = name.toLowerCase();
			// As Cloudflare does, so a missing "!" shows up here too.
			headers[key] = key in headers ? `${headers[key]}, ${value}` : value;
		}
	}
	return headers;
}

/** Returns a list of problems. An empty list means that everything works. */
export async function checkSite(base: string, folder: string) {
	const problems: string[] = [];
	const headerText = readFileSync(join(folder, "_headers"), "utf8");
	const get = (url: URL) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000) });

	async function check(path: string, expected: Buffer, status = 200) {
		const response = await get(new URL(path, base));
		const body = Buffer.from(await response.arrayBuffer());
		if (response.status !== status) {
			const target = response.headers.get("location");
			problems.push(`${path} returned ${response.status}${target ? `, a redirect to ${target}` : ""}, not ${status}`);
			return;
		}
		// Cloudflare can add scripts to a page. A changed page would make the privacy policy wrong.
		if (!body.equals(expected)) problems.push(`${path} is different from the built file`);
		if (response.headers.has("set-cookie")) problems.push(`${path} sets a cookie, but the privacy policy says that there are none`);
		for (const [name, value] of Object.entries(headersFor(path, headerText))) {
			const actual = response.headers.get(name);
			const matches = name === "content-type" ? actual?.split(";")[0].trim() === value : actual === value;
			if (!matches) problems.push(`${path} has the wrong ${name} header: ${actual ?? "none"}`);
		}
	}

	const files = (readdirSync(folder, { recursive: true }) as string[])
		.filter((path) => statSync(join(folder, path)).isFile() && path !== "_headers")
		.map((path) => path.split(sep).join("/"));
	const pages = new Map(files.map((path) => [`/${path}`.replace(/\/index\.html$/, "/"), readFileSync(join(folder, path))]));
	const notFound = pages.get("/404.html")!;
	pages.delete("/404.html");

	await Promise.all([
		...[...pages].map(([path, expected]) => check(path, expected)),
		check("/no-such-page", notFound, 404),
	]);

	const outside = new Set<string>();
	for (const [path, body] of [...pages, ["/404.html", notFound] as const]) {
		if (path !== "/404.html" && !path.endsWith("/")) continue;
		const html = body.toString();
		// Addresses for shared links and search engines must be absolute, so they need their own check.
		for (const [, target] of html.matchAll(/ (?:content|rel="canonical" href)="(https:[^"]*)"/g)) {
			if (!pages.has(new URL(target).pathname)) problems.push(`${path} names ${target}, which does not exist`);
		}
		for (const [, name, target] of html.replace(/<link rel="canonical"[^>]*>/, "").matchAll(/\s(href|src)="([^"]*)"/g)) {
			const url = new URL(target.replaceAll("&amp;", "&"), new URL(path, "https://site.invalid"));
			if (url.protocol === "mailto:") continue;
			if (url.host !== "site.invalid") {
				if (name === "src") problems.push(`${path} loads ${target} from another site`);
				else outside.add(url.href);
				continue;
			}
			const page = pages.get(url.pathname);
			if (!page) problems.push(`${path} links to ${target}, which does not exist`);
			else if (url.hash && !page.includes(`id="${url.hash.slice(1)}"`)) problems.push(`${path} links to ${target}, but that part does not exist`);
		}
	}
	await Promise.all([...outside].map(async (link) => {
		const { status } = await fetch(link, { signal: AbortSignal.timeout(15_000) });
		if (status !== 200) problems.push(`${link} returned ${status}`);
	}));
	return problems;
}

if (isMain(import.meta.url)) {
	const base = process.argv[2];
	if (!base) {
		console.error("Give the address of the site, such as https://<domain>");
		process.exit(2);
	}
	const problems = await checkSite(base, fileURLToPath(new URL("dist", import.meta.url)))
		.catch((error) => [`${base} did not answer: ${error.cause?.message ?? error.message}`]);
	for (const problem of problems) console.error(`  - ${problem}`);
	console.log(problems.length ? `${base} is not right yet.` : `${base} works: pages, links, and headers.`);
	process.exitCode = problems.length ? 1 : 0;
}
