// Tells iPhones that the app opens /i/ links.
import { settings } from "../../site.ts";

export const GET = () => Response.json({
	applinks: {
		details: [{ appIDs: [`${settings.APPLE_TEAM_ID}.com.kurtjallo.PoopPal`], components: [{ "/": "/i" }, { "/": "/i/*" }] }],
	},
});
