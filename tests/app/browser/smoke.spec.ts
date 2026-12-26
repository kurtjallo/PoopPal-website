// The check for each release (smoke.ts) must find nothing wrong with a site that works, and something with one that does not.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { serveSite } from "../site.mjs";
import { startSmallServer } from "../smallServer.mjs";
import { folderOf } from "./build.ts";

test.skip(({ browserName }) => browserName !== "chromium", "It starts both browsers by itself");

const smoke = (address: string) => new Promise<{ code: number | null; output: string }>((done) => {
	const script = spawn(process.execPath, [join(import.meta.dirname, "../../../smoke.ts"), address]);
	let output = "";
	for (const stream of [script.stdout, script.stderr]) stream.on("data", (text) => { output += text; });
	script.on("close", (code) => done({ code, output }));
});

test("the smoke check passes on a site that works, and changes nothing on the server", async () => {
	const server = await startSmallServer();
	for (const [name, options] of [["accounts", { server }], ["alone", {}]] as const) {
		const site = await serveSite(folderOf(name), options);
		const { code, output } = await smoke(site.url);
		expect(output).not.toContain("WRONG");
		expect(output).toContain("WebKit, as in Safari: the app opens without a connection");
		expect(code).toBe(0);
		site.close();
	}
	expect(server.calls.map(({ method, path }) => `${method} ${path}`)).toEqual(["GET /auth/v1/settings", "GET /rest/v1/entries"]);
	server.close();
});

test("the smoke check finds an app that does not start", async () => {
	const site = await serveSite(folderOf("alone"));
	site.change = (path) => path.endsWith(".js") && path.startsWith("/_astro/") ? Buffer.from("throw new Error('broken')") : undefined;
	const { code, output } = await smoke(site.url);
	expect(output).toContain("WRONG  Chromium: a log can be saved and read back");
	expect(code).toBe(1);
	site.close();
});
