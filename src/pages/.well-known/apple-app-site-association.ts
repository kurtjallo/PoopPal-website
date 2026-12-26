// Tells iPhones that the app opens /i/ links, and that it can save and fill in the password for this site.
import { settings } from "../../site.ts";

const app = `${settings.APPLE_TEAM_ID}.com.kurtjallo.PoopPal`;

export const GET = () => Response.json({
	applinks: {
		details: [{ appIDs: [app], components: [{ "/": "/i" }, { "/": "/i/*" }] }],
	},
	webcredentials: { apps: [app] },
});
