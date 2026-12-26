// Tells iPhones that the app opens /i/ links, and that it can save and fill in the password for this site.
// Without a team ID there is no such app, and no file.
import { has, settings } from "../../site.ts";

const app = `${settings.APPLE_TEAM_ID}.com.kurtjallo.PoopPal`;

export const getStaticPaths = () => has("APPLE_TEAM_ID") ? [{ params: { file: "apple-app-site-association" } }] : [];

export const GET = () => Response.json({
	applinks: {
		details: [{ appIDs: [app], components: [{ "/": "/i" }, { "/": "/i/*" }] }],
	},
	webcredentials: { apps: [app] },
});
