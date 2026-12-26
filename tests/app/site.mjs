// Builds the site with made-up settings, and serves it with the real security headers.
// The built page then gets the address of a test server in place of Supabase. Nothing else changes.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { headersFor } from "../../check.ts";
import { good } from "../helpers.mjs";

const types = { css: "text/css", html: "text/html; charset=utf-8", ico: "image/x-icon", jpg: "image/jpeg", js: "text/javascript", png: "image/png", svg: "image/svg+xml", ttf: "font/ttf", webmanifest: "application/manifest+json", webp: "image/webp", woff2: "font/woff2", txt: "text/plain", xml: "application/xml" };

/** `server` is { url, key } of a test server, or undefined for the made-up address, which does not exist. */
export async function serveSite(dist, { server, port = 0 } = {}) {
	const fill = (text) => server ? text.replaceAll(good.SUPABASE_URL, server.url).replaceAll(good.SUPABASE_KEY, server.key) : text;
	const headers = fill(readFileSync(join(dist, "_headers"), "utf8"));
	const site = createServer((request, response) => {
		const { pathname } = new URL(request.url, "http://site");
		const path = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
		let status = 200;
		let body;
		try {
			body = readFileSync(join(dist, path));
		} catch {
			status = 404;
			body = readFileSync(join(dist, "404.html"));
		}
		if (path.endsWith(".html")) body = fill(body.toString());
		const type = types[status === 404 ? "html" : path.split(".").at(-1)] ?? "application/octet-stream";
		// Strict-Transport-Security would turn the address of this local server into https.
		const { "strict-transport-security": _, ...rest } = headersFor(pathname, headers);
		response.writeHead(status, { "content-type": type, "cache-control": "no-store", ...rest }).end(body);
	});
	await new Promise((done) => site.listen(port, "127.0.0.1", done));
	return { url: `http://127.0.0.1:${site.address().port}`, close: () => site.close() };
}
