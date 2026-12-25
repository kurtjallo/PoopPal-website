import { settings } from "../site.ts";

export const GET = () => new Response(`User-agent: *\nAllow: /\n\nSitemap: https://${settings.DOMAIN}/sitemap.xml\n`);
