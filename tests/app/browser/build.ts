import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build, copyWebsite } from "../../helpers.mjs";

/** The built sites that the tests open: one with accounts, one without, one with the check for robots, and two later releases of the one without. */
export const sites = {
	accounts: {},
	alone: { EMAIL_SIGN_IN: "off", GOOGLE_WEB_CLIENT_ID: "" },
	robotCheck: { GOOGLE_WEB_CLIENT_ID: "" },
	next: { EMAIL_SIGN_IN: "off", GOOGLE_WEB_CLIENT_ID: "" },
	off: { EMAIL_SIGN_IN: "off", GOOGLE_WEB_CLIENT_ID: "", WORKS_OFFLINE: "off" },
};
export const folderOf = (name: keyof typeof sites) => join(import.meta.dirname, "../../../.cache/sites", name);

export default function setup() {
	for (const [name, settings] of Object.entries(sites)) {
		const cleanUps: (() => void)[] = [];
		const copy = copyWebsite({ after: (run: () => void) => cleanUps.push(run) }, { APP_NAME: "PoopPal", ...settings });
		// So its program is a different file.
		const words = join(copy, "src/app/words.ts");
		if (name === "next") writeFileSync(words, readFileSync(words, "utf8").replace("PoopPal is a tracker.", "PoopPal is a new tracker."));
		const { status, stderr } = build(copy);
		if (status !== 0) throw new Error(stderr);
		const folder = folderOf(name as keyof typeof sites);
		rmSync(folder, { recursive: true, force: true });
		cpSync(join(copy, "dist"), folder, { recursive: true });
		for (const run of cleanUps) run();
	}
}
