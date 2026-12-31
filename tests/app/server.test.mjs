// The real client of the server, with a network that the test controls, and the way back from Google.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { finishGoogle, startGoogle } from "../../src/app/account/google.ts";
import { laterServer } from "../../src/app/account/login.ts";
import { SupabaseServer } from "../../src/app/account/supabase.ts";
import { MemoryStorage, poop } from "./fakes.mjs";

const [me, other] = [crypto.randomUUID(), crypto.randomUUID()];
const email = "alex@example.com";
const rejects = (promise, problem) => assert.rejects(promise, (error) => {
	assert.equal(error.problem, problem);
	// The text of an error can quote what the person typed.
	assert.equal(error.message, problem);
	return true;
});

/** `answer` gets the path and the body of each request. Null means that there is no connection. */
function client(t, answer, { user = me, expiresIn = 3600 } = {}) {
	const storage = new MemoryStorage();
	if (user) {
		storage.setItem("pooppal.login", JSON.stringify({
			access_token: "e30.e30.c2ln", refresh_token: "r", token_type: "bearer", expires_in: expiresIn, expires_at: Math.floor(Date.now() / 1000) + expiresIn, user: { id: user },
		}));
	}
	const requests = [];
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const { pathname, search } = new URL(input);
		const request = { method: init.method, path: pathname + search, body: init.body ? JSON.parse(init.body) : undefined, headers: Object.fromEntries(new Headers(init.headers)) };
		requests.push(request);
		const result = await answer(request);
		if (!result) throw new TypeError("Failed to fetch");
		const [status, body] = result;
		return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
	});
	return { server: new SupabaseServer("https://sample.supabase.co", "sb_publishable_test", storage), requests, storage };
}

test("a call for an account that is not signed in is never sent", async (t) => {
	const { server, requests } = client(t, () => null);
	for (const call of [
		server.upload(other, poop()), server.entries(other, null), server.friends(other), server.deleteAccount(other), server.profile(other), server.createInvite(other),
	]) await rejects(call, "signedOut");
	assert.equal(requests.length, 0);
	await rejects(server.upload(me, poop()), "noConnection");
	assert.equal(requests.length, 1);
	await rejects(server.deleteAccount(me), "noConnection");
});

test("each answer of the login service has its own problem, and never its own text", async (t) => {
	const problems = {
		invalid_credentials: "wrongEmailOrPassword", email_not_confirmed: "emailNotConfirmed", validation_failed: "badEmail", email_address_invalid: "badEmail",
		over_request_rate_limit: "tooManyTries", captcha_failed: "robotCheckFailed", unexpected_failure: "unavailable",
	};
	for (const [error_code, problem] of Object.entries(problems)) {
		const { server } = client(t, () => [400, { error_code, msg: `secret ${email}` }], { user: null });
		await rejects(server.signIn({ kind: "email", email, password: "p" }), problem);
	}
	const { server } = client(t, () => [502, { msg: "secret" }], { user: null });
	await rejects(server.signUp(email, "p"), "unavailable");
	const offline = client(t, () => null, { user: null });
	await rejects(offline.server.signUp(email, "p"), "noConnection");
});

test("a sign-up and a new code never say whether the email has an account", async (t) => {
	const { server } = client(t, () => [422, { error_code: "user_already_exists", msg: "secret" }], { user: null });
	await server.signUp(email, "p");
	const limited = client(t, () => [429, { error_code: "over_email_send_rate_limit", msg: "secret" }], { user: null });
	await limited.server.sendCode(email, "newAccount");
	await limited.server.sendCode(email, "forgottenPassword");
});

test("the check for robots goes with every call that can send an email or try a password", async (t) => {
	const { server, requests } = client(t, () => [200, { id: me }], { user: null });
	await server.signUp(email, "p", "token-1");
	await server.sendCode(email, "newAccount", "token-2");
	await server.sendCode(email, "forgottenPassword", "token-3");
	await server.signIn({ kind: "email", email, password: "p", robotToken: "token-4" }).catch(() => {});
	assert.deepEqual(requests.map(({ body }) => body.gotrue_meta_security.captcha_token), ["token-1", "token-2", "token-3", "token-4"]);
	// Codes, not links.
	for (const { path } of requests) assert.doesNotMatch(path, /redirect_to/);
});

test("problems of the database say whether to wait, sign in, or give up on one log", async (t) => {
	const cases = [
		[400, { code: "23514", message: "secret" }, "refused"], [400, { code: "22P02", message: "secret" }, "refused"],
		[400, { code: "23514", message: 'violates check constraint "display_name_is_polite"' }, "nameNotAllowed"],
		[400, { code: "P0001", message: "profile_required" }, "signedOut"], [400, { code: "P0001", message: "too_many_entries" }, "refused"],
		[403, { code: "42501", message: "secret" }, "unavailable"], [503, { code: "", message: "secret" }, "unavailable"],
	];
	for (const [status, body, problem] of cases) await rejects(client(t, () => [status, body]).server.upload(me, poop()), problem);
	await rejects(client(t, () => [401, {}]).server.deleteAccount(me), "signedOut");
	await rejects(client(t, () => [502, {}]).server.deleteAccount(me), "unavailable");
	await client(t, () => null).server.notifyFriends();
});

test("an upload sends every field, also the empty ones", async (t) => {
	const { server, requests } = client(t, () => [201]);
	const entry = { ...poop(), poop: null, symptoms: ["fever"] };
	await server.upload(me, entry);
	const [{ method, path, body, headers }] = requests;
	assert.deepEqual([method, path], ["POST", "/rest/v1/entries?on_conflict=owner_id%2Cid"]);
	assert.match(headers.prefer, /resolution=merge-duplicates/);
	assert.deepEqual(body, {
		id: entry.id, owner_id: me, kind: "check_in", occurred_at: "2027-01-01T12:00:00.000Z", local_day: entry.localDay,
		shape: null, size: null, color: null, color_cause: null, symptoms: ["fever"], on_period: false,
	});
});

test("a login that the server ended is gone, and one that nobody could renew stays", async (t) => {
	const ended = client(t, () => [400, { error_code: "refresh_token_not_found", msg: "secret" }], { expiresIn: -60 });
	await rejects(ended.server.profile(me), "signedOut");
	assert.equal(ended.server.signedInUser(), null);
	const offline = client(t, () => null, { expiresIn: -60 });
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const answer = rejects(offline.server.profile(me), "noConnection");
	for (let turn = 0; turn < 200; turn++) { t.mock.timers.tick(30_000); await new Promise((done) => setImmediate(done)); }
	await answer;
	assert.equal(offline.server.signedInUser(), me);
	t.mock.timers.reset();
});

/** Moves the clock while the library waits before it tries again. */
async function hurry(t, work) {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	let isDone = false;
	const answer = work().finally(() => { isDone = true; });
	while (!isDone) { t.mock.timers.tick(30_000); await new Promise((done) => setImmediate(done)); }
	t.mock.timers.reset();
	return answer;
}

test("only an answer that says that the login is gone ends it", async (t) => {
	for (const error_code of ["refresh_token_not_found", "refresh_token_already_used", "session_not_found", "session_expired", "user_banned"]) {
		const { server } = client(t, () => [400, { code: 400, error_code, msg: "secret" }], { expiresIn: -60 });
		await rejects(server.profile(me), "signedOut");
		assert.equal(server.signedInUser(), null, error_code);
	}
	for (const answer of [[429, { error_code: "over_request_rate_limit" }], [400, { error_code: "unexpected" }], [400, "<html>"], [403, {}], [540, {}]]) {
		const { server, requests } = client(t, () => answer, { expiresIn: -60 });
		await hurry(t, () => rejects(server.profile(me), "unavailable"));
		assert.equal(server.signedInUser(), me, `${answer[0]}`);
		// Someone who is told that there were too many requests must not send more at once.
		if (answer[0] === 429) assert.equal(requests.length, 1);
	}
});

test("a login that the server calls expired is renewed once, and the call goes again", async (t) => {
	const expired = [401, { code: "PGRST303", message: "JWT expired" }];
	const isRenewal = (path) => path.includes("grant_type=refresh_token");
	const { server, requests } = client(t, ({ path, headers }) => isRenewal(path) ? renewed(me) : headers.authorization === "Bearer e30.e30.bmV3" ? [201] : expired);
	await server.upload(me, poop());
	assert.deepEqual(requests.map(({ path }) => isRenewal(path)), [false, true, false]);
	const broken = client(t, ({ path }) => isRenewal(path) ? renewed(me) : expired);
	await rejects(broken.server.upload(me, poop()), "unavailable");
	assert.equal(broken.requests.length, 3);
	// Not into the account of someone else.
	const theirs = client(t, ({ path }) => isRenewal(path) ? renewed(other) : expired);
	await rejects(theirs.server.upload(me, poop()), "signedOut");
	assert.equal(theirs.requests.length, 2);
});

test("a login lasts for its time on the clock of this device, also if that clock is wrong", async (t) => {
	for (const hours of [-2, 2]) {
		const end = Math.floor(Date.now() / 1000) + 3600 + hours * 3600;
		const { server, storage, requests } = client(t, ({ path }) => path.startsWith("/auth/") ? [200, { ...renewed(me)[1], expires_at: end }] : [201], { user: null });
		await server.signIn({ kind: "google", idToken: token, nonce: "n", name: "Alex" });
		const { expires_at } = JSON.parse(storage.getItem("pooppal.login"));
		assert.ok(Math.abs(expires_at - Date.now() / 1000 - 3600) < 60, `${hours} hours`);
		for (let count = 0; count < 3; count++) await server.upload(me, poop());
		assert.equal(requests.length, 4);
	}
});

// The code that talks to the server comes later than the log

/** `load` is the download of that code. */
function later(t, load, options) {
	const { server, storage, requests } = client(t, () => [200, []], options);
	return { server: laterServer(storage, () => load(server)), storage, requests };
}

test("the login is known, and goes away, before the code for the server is there", async (t) => {
	let arrive;
	const { server, storage, requests } = later(t, (real) => new Promise((done) => { arrive = () => done(real); }));
	assert.equal(server.signedInUser(), me);
	const profile = server.profile(me);
	const ended = server.signOut();
	assert.equal(storage.getItem("pooppal.login"), null);
	assert.equal(server.signedInUser(), null);
	arrive();
	await rejects(profile, "signedOut");
	await ended;
	assert.deepEqual(requests.map(({ path, headers }) => [path, headers.authorization]), [["/auth/v1/logout?scope=local", "Bearer e30.e30.c2ln"]]);
});

test("a download of that code that fails or hangs counts as no connection, and the next call tries again", async (t) => {
	let tries = 0;
	const { server } = later(t, async (real) => { if (++tries < 3) throw new TypeError("Failed to fetch"); return real; });
	await rejects(server.profile(me), "noConnection");
	await server.signOut();
	assert.equal(tries, 2);
	await rejects(server.profile(me), "signedOut");
	assert.equal(tries, 3);
	const slow = later(t, () => new Promise(() => {}));
	await hurry(t, () => rejects(slow.server.profile(me), "noConnection"));
});

test("signing out removes the login at once, and tells the server afterwards", async (t) => {
	const { server, storage, requests } = client(t, () => null);
	assert.equal(server.signedInUser(), me);
	const ended = server.signOut();
	assert.equal(storage.getItem("pooppal.login"), null);
	await ended;
	assert.deepEqual(requests.map(({ method, path, headers }) => [method, path, headers.authorization]), [["POST", "/auth/v1/logout?scope=local", "Bearer e30.e30.c2ln"]]);
});

const renewed = (user) => [200, { access_token: "e30.e30.bmV3", refresh_token: "new", token_type: "bearer", expires_in: 3600, user: { id: user } }];
const turn = () => new Promise((done) => setTimeout(done, 20));

test("an expired login is gone at once too, and an answer that still comes does not bring it back", async (t) => {
	let answerNow;
	const { server, storage, requests } = client(t, ({ path }) => path.includes("grant_type=refresh_token") ? new Promise((done) => { answerNow = () => done(renewed(me)); }) : null, { expiresIn: -60 });
	const waiting = rejects(server.profile(me), "signedOut");
	await turn();
	void server.signOut();
	assert.equal(storage.getItem("pooppal.login"), null);
	await turn();
	assert.equal(storage.getItem("pooppal.login"), null);
	answerNow();
	await waiting;
	await turn();
	assert.equal(storage.getItem("pooppal.login"), null);
	assert.ok(requests.every(({ path }) => !path.startsWith("/rest/")));
});

test("a sign-out that is still on its way does not end the sign-in of the next person", async (t) => {
	let answerNow;
	const { server } = client(t, ({ path }) => path.includes("/logout") ? new Promise((done) => { answerNow = () => done([204]); }) : renewed(other));
	const ended = server.signOut();
	assert.equal(await server.signIn({ kind: "google", idToken: token, nonce: "n", name: "Bo" }), other);
	await turn();
	answerNow();
	await ended;
	assert.equal(server.signedInUser(), other);
});

test("a request always goes with the login that was checked, even if someone else signs in at that moment", async (t) => {
	const { server, storage, requests } = client(t, () => [200, []]);
	const mine = storage.getItem("pooppal.login");
	const theirs = JSON.stringify({ ...JSON.parse(mine), access_token: "e30.e30.b3RoZXI", user: { id: other } });
	// The other person signs in after the first look, then after the second one, and so on.
	for (let looks = 1; looks < 8; looks++) for (const call of [() => server.profile(me), () => server.createInvite(me), () => server.deleteAccount(me)]) {
		let left = looks;
		storage.getItem = () => left-- > 0 ? mine : theirs;
		await call().catch(() => {});
	}
	assert.ok(requests.length > 0);
	assert.deepEqual(new Set(requests.map(({ headers }) => headers.authorization)), new Set(["Bearer e30.e30.c2ln"]));
});

test("the login is away while the server deletes the account, and comes back only after a failure", async (t) => {
	let answerNow;
	const wait = (status) => client(t, () => new Promise((done) => { answerNow = () => done([status, {}]); }));
	const works = wait(200);
	const deleted = works.server.deleteAccount(me);
	await turn();
	assert.equal(works.server.signedInUser(), null);
	answerNow();
	await deleted;
	assert.equal(works.server.signedInUser(), null);

	const fails = wait(502);
	const login = fails.storage.getItem("pooppal.login");
	const failed = rejects(fails.server.deleteAccount(me), "unavailable");
	await turn();
	assert.equal(fails.server.signedInUser(), null);
	answerNow();
	await failed;
	assert.equal(fails.storage.getItem("pooppal.login"), login);

	// Someone else can sign in in another tab in the meantime.
	const late = wait(502);
	const tooLate = rejects(late.server.deleteAccount(me), "unavailable");
	await turn();
	const theirs = JSON.stringify({ user: { id: other } });
	late.storage.setItem("pooppal.login", theirs);
	answerNow();
	await tooLate;
	assert.equal(late.storage.getItem("pooppal.login"), theirs);
});

test("a damaged login in the browser counts as signed out", () => {
	const storage = new MemoryStorage();
	storage.setItem("pooppal.login", "{oops");
	assert.equal(new SupabaseServer("https://sample.supabase.co", "sb_publishable_test", storage).signedInUser(), null);
});

// Google

const clientID = "123-abc.apps.googleusercontent.com";
const claims = Buffer.from(JSON.stringify({ name: "Zoë Ünal" })).toString("base64url");
const token = `e30.${claims}.c2ln`;

test("Google's page gets only a hash of the secret value, and no secret of ours", async () => {
	const storage = new MemoryStorage();
	const page = new URL(await startGoogle(clientID, "https://pal.app/app/", "invite-code", storage));
	const trip = JSON.parse(storage.getItem("pooppal.google"));
	assert.equal(page.origin + page.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
	assert.deepEqual(Object.fromEntries(page.searchParams), {
		client_id: clientID, redirect_uri: "https://pal.app/app/", response_type: "id_token", scope: "openid email profile", state: trip.state,
		nonce: createHash("sha256").update(trip.nonce).digest("hex"), prompt: "select_account",
	});
	assert.match(trip.nonce, /^[0-9a-f]{64}$/);
	assert.ok(!page.href.includes(trip.nonce) && !page.href.includes("invite-code"));
});

test("only the answer to this very sign-in counts, and it counts once", async () => {
	const storage = new MemoryStorage();
	await startGoogle(clientID, "https://pal.app/app/", "invite-code", storage);
	const { state, nonce } = JSON.parse(storage.getItem("pooppal.google"));
	assert.equal(finishGoogle("/tracker", storage), null);
	assert.equal(finishGoogle("", storage), null);
	const answer = `state=${state}&id_token=${token}`;
	assert.deepEqual(finishGoogle(answer, storage), { kind: "login", idToken: token, nonce, name: "Zoë Ünal", invite: "invite-code" });
	assert.deepEqual(finishGoogle(answer, storage), { kind: "failed", invite: null });
	for (const [query, kind] of [[`state=STATE&error=access_denied`, "cancelled"], [`state=wrong&id_token=${token}`, "failed"], ["state=wrong&error=access_denied", "failed"], ["state=STATE&error=server_error", "failed"], ["state=STATE&id_token=", "failed"]]) {
		await startGoogle(clientID, "https://pal.app/app/", null, storage);
		const trip = JSON.parse(storage.getItem("pooppal.google"));
		assert.deepEqual(finishGoogle(query.replace("STATE", trip.state), storage), { kind, invite: null }, query);
		assert.equal(storage.getItem("pooppal.google"), null);
	}
});
