// Vercel does not read the _headers file of Cloudflare. This writes the same rules for Vercel, and copies the finished
// site to .vercel-site. Run after npm run build: node vercel.ts && npx vercel deploy .vercel-site --prod
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Rule { source: string; headers: { key: string; value: string }[] }

/** A later rule wins on Vercel, so the lines with "!" have nothing to do. */
function rules(text: string): Rule[] {
	const found: Rule[] = [];
	for (const line of text.split("\n").filter((line) => line.trim())) {
		if (/^\S/.test(line)) {
			found.push({ source: line.endsWith("*") ? `${line.slice(0, -1)}(.*)` : line, headers: [] });
		} else if (!/^\s+! /.test(line)) {
			const [, key, value] = line.match(/^\s+([^:]+):\s*(.*)$/)!;
			found.at(-1)!.headers.push({ key, value });
		}
	}
	return found;
}

process.chdir(import.meta.dirname);
const folder = ".vercel-site";
// The folder .vercel names the project, so it stays.
if (existsSync(folder)) for (const name of readdirSync(folder)) if (name !== ".vercel") rmSync(join(folder, name), { recursive: true });
cpSync("dist", folder, { recursive: true });
rmSync(join(folder, "_headers"));
const pages = (readdirSync("dist", { recursive: true }) as string[]).filter((path) => path.endsWith("/index.html")).map((path) => `/${path.slice(0, -"/index.html".length)}`);
writeFileSync(join(folder, "vercel.json"), JSON.stringify({
	framework: null, buildCommand: "", installCommand: "", outputDirectory: ".",
	headers: rules(readFileSync("dist/_headers", "utf8")),
	// The web app works offline only at the address with the slash.
	redirects: pages.map((page) => ({ source: page, destination: `${page}/`, permanent: false })),
}, null, "\t"));
console.log(`Ready in ${folder}`);
