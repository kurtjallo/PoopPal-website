import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { checkSite } from "../check.ts";
import { build, copyWebsite, serve } from "./helpers.mjs";

const linkFile = "/.well-known/apple-app-site-association";

function built(t) {
	const folder = copyWebsite(t, {});
	assert.equal(build(folder).status, 0);
	return join(folder, "dist");
}

test("a correct site passes", async (t) => {
	const folder = built(t);
	assert.deepEqual(await checkSite(await serve(t, folder), folder), []);
});

test("each fault on the server is reported", async (t) => {
	const folder = built(t);
	const faults = [
		[linkFile, (answer) => { answer.status = 301; answer.headers.location = "/x"; }, /redirect to \/x/],
		[linkFile, (answer) => { answer.status = 404; }, /returned 404/],
		[linkFile, (answer) => { answer.headers["content-type"] = "application/octet-stream"; }, /content-type/],
		["/privacy/", (answer) => { delete answer.headers["content-security-policy"]; }, /content-security-policy header: none/],
		["/i/", (answer) => { delete answer.headers["x-robots-tag"]; }, /x-robots-tag/],
		// A browser that keeps the worker would miss the next release.
		["/app/sw.js", (answer) => { answer.headers["cache-control"] = "public, max-age=14400"; }, /cache-control header: public, max-age=14400/],
		["/support/", (answer) => { answer.body += "<script src=/cdn-cgi/x.js></script>"; }, /different from the built file/],
		["/", (answer) => { answer.headers["set-cookie"] = "a=b"; }, /cookie/],
		["/no-such-page", (answer) => { answer.status = 200; }, /returned 200, not 404/],
	];
	for (const [path, breakIt, message] of faults) {
		const base = await serve(t, folder, (answer) => { if (answer.path === path) breakIt(answer); });
		const problems = await checkSite(base, folder);
		assert.equal(problems.length, 1, `${path}: ${problems}`);
		assert.match(problems[0], message);
	}
});

test("broken links and outside files are reported", async (t) => {
	const folder = built(t);
	const page = join(folder, "support/index.html");
	writeFileSync(page, readFileSync(page, "utf8").replace("</main>",
		'<meta property="og:image" content="https://sample-pal.pages.dev/gone.jpg"><a href="/gone/">a</a><a href="/privacy/#gone">b</a><img src="https://evil.app/x.png"></main>'));
	const problems = await checkSite(await serve(t, folder), folder);
	assert.equal(problems.length, 4, `${problems}`);
});

/** Every other tool stays the real one. */
function fakeWrangler(folder, script) {
	const [real, own] = [realpathSync(join(folder, "node_modules")), join(folder, "node_modules")];
	rmSync(own);
	mkdirSync(join(own, ".bin"), { recursive: true });
	for (const [from, to] of [[real, own], [join(real, ".bin"), join(own, ".bin")]]) {
		for (const name of readdirSync(from)) if (name !== ".bin" && !(to !== own && name === "wrangler")) symlinkSync(join(from, name), join(to, name));
	}
	writeFileSync(join(own, ".bin/wrangler"), `#!/bin/sh\n${script}\n`);
	chmodSync(join(own, ".bin/wrangler"), 0o755);
}

test("publishing runs only the versions that package-lock.json names", () => {
	const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
	assert.match(JSON.parse(read("../package.json")).devDependencies.wrangler ?? "", /^\d+\.\d+\.\d+$/);
	for (const path of ["../publish.sh", "../README.md"]) assert.doesNotMatch(read(path), /npx --yes|wrangler@/, path);
	const actions = read("../.github/workflows/tests.yml").match(/uses:.*/g);
	assert.ok(actions.length > 0);
	for (const action of actions) assert.match(action, /@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
});

test("publish.sh uploads nothing while a value is missing", (t) => {
	const folder = copyWebsite(t, { DOMAIN: "" });
	fakeWrangler(folder, `echo "$@" >> "${folder}/calls"`);
	const result = spawnSync("sh", [join(folder, "publish.sh")], { encoding: "utf8" });
	assert.notEqual(result.status, 0);
	assert.match(result.stderr, /DOMAIN is missing/);
	assert.ok(!existsSync(join(folder, "calls")));
});

test("publish.sh uploads what it checked, even if someone builds again while it waits", { timeout: 60_000 }, async (t) => {
	const folder = copyWebsite(t, {});
	// The real tests would start this test again.
	rmSync(join(folder, "tests"), { recursive: true });
	mkdirSync(join(folder, "tests"));
	writeFileSync(join(folder, "tests/none.test.mjs"), "");
	const temporary = join(folder, "tmp");
	mkdirSync(temporary);
	// Stands in for Wrangler: a local server, and an upload that keeps the files and then fails.
	const server = `import(${JSON.stringify(new URL("helpers.mjs", import.meta.url).href)}).then((h) => h.serve({ after() {} }, process.argv[1], undefined, +process.argv[2]))`;
	fakeWrangler(folder, `if [ "$2" = dev ]; then exec node -e '${server}' "$3" "$7"; fi
cp -R "$3" "${folder}/uploaded"
echo "$@" > "${folder}/calls"
exit 1`);
	const port = await new Promise((done) => {
		const probe = createServer().listen(0, "127.0.0.1", () => {
			const { port } = probe.address();
			probe.close(() => done(port));
		});
	});

	const publish = spawn("sh", [join(folder, "publish.sh")], {
		env: { ...process.env, TMPDIR: temporary, PORT: port },
	});
	let output = "";
	publish.stderr.on("data", (text) => { output += text; });
	const ended = new Promise((done) => publish.on("close", done));
	await new Promise((done) => {
		publish.stdout.on("data", (text) => {
			output += text;
			if (output.includes("Type the domain")) done();
		});
		ended.then(done);
	});
	assert.match(output, /Type the domain/, output);

	const settings = readFileSync(join(folder, "settings.txt"), "utf8");
	writeFileSync(join(folder, "settings.txt"), settings.replace("Sample Pal", "Wrong Pal").replace("PAGES_PROJECT = sample-pal", "PAGES_PROJECT = wrong-pal"));
	assert.equal(build(folder).status, 0);
	assert.match(readFileSync(join(folder, "dist/index.html"), "utf8"), /Wrong Pal/);
	publish.stdin.end("sample-pal.pages.dev\n");
	assert.notEqual(await ended, 0);

	assert.match(readFileSync(join(folder, "calls"), "utf8"), /--project-name sample-pal --branch main/);
	const uploaded = readFileSync(join(folder, "uploaded/index.html"), "utf8");
	assert.match(uploaded, /Sample Pal/);
	assert.doesNotMatch(uploaded, /Wrong Pal/);
	// Node keeps a cache of its own tools there.
	assert.deepEqual(readdirSync(temporary).filter((name) => name !== "node-compile-cache"), [], "the private copy is still there");
});
