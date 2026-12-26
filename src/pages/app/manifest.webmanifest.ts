// Lets "Add to Home Screen" open the web app like an app.
import { settings } from "../../site.ts";

export const GET = () => new Response(JSON.stringify({
	id: "/app/", start_url: "/app/", scope: "/app/", display: "standalone",
	name: settings.APP_NAME, short_name: settings.APP_NAME, lang: "en",
	theme_color: "#8C71FC", background_color: "#FFFFFF",
	icons: [192, 512].map((size) => ({ src: `/app-icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose: "any maskable" })),
}));
