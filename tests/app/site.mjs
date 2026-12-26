// Builds the site with made-up settings, and serves it with the real security headers.
// The built page then gets the address of a test server in place of Supabase. Nothing else changes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { headersFor } from "../../check.ts";
import { good } from "../helpers.mjs";

const types = { css: "text/css", html: "text/html; charset=utf-8", ico: "image/x-icon", jpg: "image/jpeg", js: "text/javascript", png: "image/png", svg: "image/svg+xml", ttf: "font/ttf", webmanifest: "application/manifest+json", webp: "image/webp", woff2: "font/woff2", txt: "text/plain", xml: "application/xml" };
const hash = (text) => createHash("sha256").update(text).digest("hex");

/** `server` is { url, key, robotCheck } of a test server, or undefined for the made-up address, which does not exist. `robotCheck` can stand in for Cloudflare. */
export async function serveSite(dist, { server, port = 0 } = {}) {
	const values = server ? [[good.SUPABASE_URL, server.url], [good.SUPABASE_KEY, server.key], ["https://challenges.cloudflare.com", server.robotCheck ?? "https://challenges.cloudflare.com"]] : [];
	const fill = (text) => values.reduce((text, [from, to]) => text.replaceAll(from, to), text.toString());
	/** The worker checks each file, and some are different ones now. */
	const fillWorker = (worker) => worker.toString().replace(/^\t"(.+)": "[0-9a-f]{64}"/gm, (line, path) => {
		const file = readFileSync(join(site.dist, path.endsWith("/") ? `${path}index.html` : path));
		return `\t"${path}": "${hash(/\.js$|\/$/.test(path) ? fill(file) : file)}"`;
	});
	const site = { dist, /** Can stand in for one file: gets the path, and returns the body or nothing. */ change: () => undefined };
	const http = createServer((request, response) => {
		const read = (path) => readFileSync(join(site.dist, path));
		const { pathname } = new URL(request.url, "http://site");
		const path = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
		let status = 200;
		let body;
		try {
			body = site.change(pathname) ?? read(path);
		} catch {
			status = 404;
			body = read("404.html");
		}
		if (path === "/app/sw.js") body = fillWorker(body);
		else if (/\.(html|js)$/.test(path)) body = fill(body);
		const type = types[status === 404 ? "html" : path.split(".").at(-1)] ?? "application/octet-stream";
		// Strict-Transport-Security would turn the address of this local server into https.
		const { "strict-transport-security": _, ...rest } = headersFor(pathname, fill(read("_headers")).replaceAll(`https://${good.DOMAIN}`, site.url));
		response.writeHead(status, { "content-type": type, "cache-control": "no-store", ...rest }).end(body);
	});
	await new Promise((done) => http.listen(port, "127.0.0.1", done));
	return Object.assign(site, { url: `http://127.0.0.1:${http.address().port}`, close() { http.closeAllConnections(); http.close(); } });
}
