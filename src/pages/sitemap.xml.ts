// The pages that search engines should find. Guides are added by themselves.
import { allGuides } from "../guides.ts";
import { settings } from "../site.ts";

export async function GET() {
	const paths = ["/", "/guides/", ...(await allGuides()).map(({ id }) => `/guides/${id}/`), "/support/", "/privacy/"];
	const urls = paths.map((path) => `\t<url><loc>https://${settings.DOMAIN}${path}</loc></url>\n`).join("");
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}</urlset>\n`);
}
