// Tells iPhones that the app opens /i/ links. Without a team ID there is no such app, and no file.
import { has, settings } from "../../site.ts";

export const getStaticPaths = () => has("APPLE_TEAM_ID") ? [{ params: { file: "apple-app-site-association" } }] : [];

export const GET = () => Response.json({
	applinks: {
		details: [{ appIDs: [`${settings.APPLE_TEAM_ID}.com.kurtjallo.PoopPal`], components: [{ "/": "/i" }, { "/": "/i/*" }] }],
	},
});
