// Checks settings.txt, and writes the finished site to dist. Run: npm run build
import { spawnSync } from "node:child_process";
import { appendFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { appHeaders } from "./src/headers.ts";
import { addWorker } from "./src/offline.ts";
import { readSettings } from "./src/settings.ts";

process.chdir(import.meta.dirname);
rmSync("dist", { recursive: true, force: true });
try {
	const settings = readSettings();
	const { status } = spawnSync(resolve("node_modules/.bin/astro"), ["build", "--silent"], {
		stdio: "inherit", env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1", DRAFT: "" },
	});
	if (status !== 0) throw new Error("Astro could not build the site. If node_modules is missing, run: npm ci");
	appendFileSync("dist/_headers", appHeaders(settings));
	addWorker("dist", settings);
	console.log(`Built dist for ${settings.DOMAIN}`);
} catch (error) {
	// An incomplete site must not be deployed by mistake.
	rmSync("dist", { recursive: true, force: true });
	console.error((error as Error).message);
	process.exit(1);
}
