// Writes /app/sw.js, which lets the web app open without a connection. build.ts runs this after Astro.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join, sep } from "node:path";
import { type Settings, hasAccounts } from "./settings.ts";

const page = "app/index.html";
const hash = (content: string | Buffer) => createHash("sha256").update(content).digest("hex");

/** Replaces the worker in every browser that has one, and leaves nothing behind. */
const remover = `// The setting WORKS_OFFLINE is off. This removes what an earlier version kept.
addEventListener("install", () => skipWaiting());
addEventListener("activate", (event) => event.waitUntil((async () => {
	for (const name of await caches.keys()) if (name.startsWith("pooppal-app-")) await caches.delete(name);
	await registration.unregister();
})()));
`;

/** The files that the web app uses: the page, everything that it names, and everything that those files name. */
function filesOfApp(dist: string, hasAccounts: boolean): string[] {
	const all = (readdirSync(dist, { recursive: true }) as string[]).filter((path) => statSync(join(dist, path)).isFile()).map((path) => path.split(sep).join("/"));
	// The code puts the names of most pictures together, so nothing names them.
	const found = new Set([page, ...all.filter((path) => path.startsWith("pictures/"))]);
	for (const path of found) {
		if (!/\.(html|css|js|webmanifest)$/.test(path)) continue;
		const text = readFileSync(join(dist, path), "utf8");
		for (const other of all) {
			// Astro's scripts name each other without the folder.
			const name = other.startsWith("_astro/") ? basename(other) : `/${other}`;
			if (!other.endsWith(".html") && text.includes(name)) found.add(other);
		}
	}
	// Without accounts, nobody downloads the code that talks to the server.
	if (!hasAccounts) for (const path of found) if (path.startsWith("_astro/supabase.")) found.delete(path);
	return [...found].sort();
}

export function addWorker(dist: string, settings: Settings): void {
	const target = join(dist, "app/sw.js");
	if (settings.WORKS_OFFLINE !== "on") return writeFileSync(target, remover);
	const files = filesOfApp(dist, hasAccounts(settings));
	const read = (path: string) => readFileSync(join(dist, path));
	const worker = readFileSync(join(import.meta.dirname, "worker.js"), "utf8");
	// The browser keeps the headers together with the files, so new headers are a new build too.
	const build = hash([worker, read("_headers"), ...files.map((path) => `${path} ${hash(read(path))}`)].join("\n")).slice(0, 16);
	const fill = (text: string, from: string, to: string) => {
		if (text.split(from).length !== 2) throw new Error(`${from} must be there once`);
		return text.replace(from, () => to);
	};
	writeFileSync(join(dist, page), fill(read(page).toString(), 'data-build=""', `data-build="${build}"`));
	const list = Object.fromEntries(files.map((path) => [`/${path.replace(/index\.html$/, "")}`, hash(read(path))]));
	writeFileSync(target, fill(fill(worker, 'const build = "";', `const build = "${build}";`), "const files = {};", `const files = ${JSON.stringify(list, null, "\t")};`));
}
