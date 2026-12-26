// The same checks as AccountTests.swift, SignInTests.swift, and StorageTests.swift in the iPhone app.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { ServerError } from "../../src/app/account/server.ts";
import { oneTabAtATime } from "../../src/app/account/syncLock.ts";
import { Database } from "../../src/app/storage/database.ts";
import { EntryStore } from "../../src/app/storage/entryStore.ts";
import { FakeServer, browser, checkIn, earlier, fail, google, poop, signIn, sync, timeZone } from "./fakes.mjs";

const rejects = (promise, problem) => assert.rejects(promise, { problem });
const backupOf = (server, name) => Object.fromEntries(server.people.get(server.users.get(name))?.entries ?? []);
const only = (...entries) => Object.fromEntries(entries.map((entry) => [entry.id, entry]));
/** The real locks and messages of Node.js work as in a browser. Each test has its own. */
let lockNumber = 0;
const channels = [];
after(() => { for (const channel of channels) channel.close(); });
beforeEach(() => { lockNumber++; });
function tabLock(patience, locks = navigator.locks) {
	const channel = new BroadcastChannel(`sync-${lockNumber}`);
	channels.push(channel);
	return oneTabAtATime(locks, channel, { name: `sync-${lockNumber}`, tick: 1, patience });
}
const newest = (...entries) => entries.toSorted((a, b) => b.occurredAt - a.occurredAt || (a.id < b.id ? 1 : -1));

const never = () => new Promise(() => {});
/** Long enough for everything that needs no network. */
const soon = () => new Promise((done) => setTimeout(done, 50));

// Storage

test("poops and check-ins survive a restart, newest first", async () => {
	const logs = [poop({ color: "red", symptoms: ["straining", "visible_blood"] }), checkIn(["fever"], { at: earlier + 60_000 }), poop({ at: earlier - 60_000 }), poop()];
	const app = await browser(new FakeServer(), ...logs);
	assert.deepEqual(app.store.entries, newest(...logs));
	assert.deepEqual((await app.restart()).store.entries, newest(...logs));
});

test("saving the same ID replaces the entry, and a deleted entry stays deleted", async () => {
	const [first, removed] = [poop({ color: "green" }), poop()];
	const app = await browser(new FakeServer(), first, removed);
	const edited = checkIn(["fever"], { id: first.id });
	await app.store.save(edited);
	await app.store.delete(removed.id);
	await app.store.delete(crypto.randomUUID());
	assert.deepEqual(app.store.entries, [edited]);
	const { store } = await app.restart();
	assert.deepEqual(store.entries, [edited]);
	const changes = await store.pendingChanges();
	assert.deepEqual(changes.map(({ token, ...change }) => change).sort((a, b) => a.kind < b.kind ? -1 : 1), [{ kind: "delete", id: removed.id }, { kind: "save", id: edited.id, entry: edited }]);
	for (const change of changes) await store.markUploaded(change);
	assert.equal((await app.restart()).store.waitingCount, 0);
});

test("the log still opens and saves after the browser ends the connection to its storage", async () => {
	// Safari does this to a page in the background, and says nothing.
	const factory = new IDBFactory();
	const connections = [];
	const store = await EntryStore.open(new Database({ open: (...names) => {
		const request = factory.open(...names);
		request.addEventListener("success", () => connections.push(request.result));
		return request;
	} }));
	const entry = poop();
	connections[0].close();
	await store.save(entry);
	connections[1].close();
	await store.reload();
	assert.deepEqual(store.entries, [entry]);
	assert.equal(connections.length, 3);
});

test("a log that belongs to one account cannot move to another", async () => {
	const { store } = await browser(new FakeServer());
	const owner = crypto.randomUUID();
	await store.link(owner);
	await assert.rejects(store.link(crypto.randomUUID()));
	assert.equal(store.owner, owner);
});

test("the \"Not yet\" day survives a restart, and goes away with the log", async () => {
	const app = await browser(new FakeServer());
	await app.store.setNotYet("2026-12-24");
	const { store } = await app.restart();
	assert.equal(store.notYetDay, "2026-12-24");
	await store.eraseLog();
	assert.equal((await app.restart()).store.notYetDay, null);
});

test("a download cannot bring a log back after another tab signed out and erased it", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	const owner = await signIn(app);
	const tab = await app.restart();
	await tab.account.signOut(true);
	await assert.rejects(app.store.importBackup(owner, [], [poop()], new Set()));
	assert.deepEqual((await app.restart()).store.entries, []);
});

// Consent and sign-in

test("nothing is uploaded without an account", async () => {
	const server = new FakeServer();
	const { account } = await browser(server, poop());
	await account.appOpened();
	await sync({ account }, true);
	assert.deepEqual(server.uploads, []);
	assert.equal(account.phase, "signedOut");
});

test("a new account asks for the name first, and only then uploads the whole log", async () => {
	const server = new FakeServer();
	const [first, second] = [poop(), checkIn()];
	const { account, store, settings } = await browser(server, first, second);
	await account.signIn(google("Alex"));
	assert.deepEqual(account.question, { kind: "name", suggestion: "Alex" });
	assert.deepEqual(server.uploads, []);
	assert.equal(settings.lastLogin, null);
	await account.answerName("Al");
	await account.waitForSync();
	assert.equal(account.phase, "signedIn");
	assert.deepEqual(account.profile, { name: "Al", timeZone, isSharingPaused: false });
	assert.deepEqual(backupOf(server, "Alex"), only(first, second));
	assert.equal(store.waitingCount, 0);
	assert.equal(account.backup.kind, "done");
	assert.equal(settings.lastLogin, "google");
});

test("stopping at the name question leaves you signed out", async () => {
	const server = new FakeServer();
	const { account, store } = await browser(server, poop());
	await account.signIn(google("Alex"));
	await account.cancelSignIn();
	await account.appOpened();
	assert.deepEqual([account.phase, account.question, server.user, store.owner, server.uploads.length], ["signedOut", null, null, null, 0]);
});

test("a failed name can be tried again", async () => {
	const server = new FakeServer();
	const { account } = await browser(server, poop());
	await account.signIn(google("Alex"));
	server.failure = "noConnection";
	await rejects(account.answerName("Alex"), "noConnection");
	assert.equal(account.question.kind, "name");
	server.failure = null;
	await account.answerName("Alex");
	assert.equal(account.phase, "signedIn");
});

test("a login that has no consent in this browser is dropped", async () => {
	const server = new FakeServer();
	server.user = crypto.randomUUID();
	const { account } = await browser(server, poop());
	assert.equal(account.phase, "signedOut");
	await account.appOpened();
	assert.equal(server.user, null);
	assert.deepEqual(server.uploads, []);
});

test("a login of a sign-in that another tab has not finished is left alone", async () => {
	const server = new FakeServer();
	server.user = crypto.randomUUID();
	const { store, settings } = await browser(server);
	const { Account } = await import("../../src/app/account/account.ts");
	settings.hasUnfinishedSignIn = true;
	await new Account(store, server, settings, { hold() {}, release() {}, isHeld: async () => true }).appOpened();
	assert.notEqual(server.user, null);
	assert.equal(settings.hasUnfinishedSignIn, true);
});

test("a page that slept while another tab signed in does not end that login", async () => {
	const server = new FakeServer();
	const old = await browser(server, poop());
	const other = await old.restart();
	await signIn(other, "Alex");
	await old.account.appOpened();
	assert.equal(server.signedInUser(), other.account.owner);
	assert.ok(other.account.owner);
});

test("opening the app does not drop a sign-in that starts at the same moment, as after Google's page", async () => {
	const server = new FakeServer();
	const { account } = await browser(server);
	const opened = account.appOpened();
	const signedIn = account.signIn(google("Alex"));
	await Promise.all([opened, signedIn]);
	assert.equal(account.question?.kind, "name");
	assert.notEqual(server.user, null);
});

// Restore

test("logs come back in a second browser, page by page, and nothing waits for upload", async () => {
	const server = new FakeServer();
	const first = await browser(server, ...[0, 1, 2, 3, 4].map((offset) => poop({ at: earlier + offset * 1000 })));
	await signIn(first);
	const uploads = server.uploads.length;
	const second = await browser(server);
	await second.account.signIn(google("Alex"));
	assert.equal(second.account.question, null);
	await second.account.waitForSync();
	assert.deepEqual(second.store.entries, first.store.entries);
	assert.equal(second.store.waitingCount, 0);
	assert.equal(server.uploads.length, uploads);
});

test("a restore keeps the logs that were already there", async () => {
	const server = new FakeServer();
	await signIn(await browser(server, poop()));
	const second = await browser(server, poop({ at: earlier + 60_000 }));
	await signIn(second);
	assert.equal(second.store.entries.length, 2);
	assert.equal(Object.keys(backupOf(server, "Alex")).length, 2);
});

test("an entry deleted on another device goes away, even if it was edited here", async () => {
	const server = new FakeServer();
	const [kept, removed] = [poop(), poop({ at: earlier + 1000 })];
	const [first, second] = [await browser(server, kept, removed), await browser(server)];
	await signIn(first);
	await signIn(second);
	await first.store.delete(removed.id);
	await sync(first);
	await second.store.save(poop({ id: removed.id, color: "green" }));
	await sync(second, true);
	assert.deepEqual(second.store.entries, [kept]);
	assert.equal(second.store.waitingCount, 0);
	assert.deepEqual(backupOf(server, "Alex"), only(kept));
});

test("an edit made during a download is not overwritten", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	await signIn(app);
	const [edited, logged] = [poop({ id: entry.id, color: "green" }), poop({ at: earlier + 9000 })];
	server.before.download = async () => {
		await app.store.save(edited);
		await app.store.save(logged);
		app.account.sync();
	};
	await sync(app, true);
	assert.deepEqual(app.store.entries, [logged, edited]);
	assert.deepEqual(backupOf(server, "Alex"), only(edited, logged));
});

test("a log that another device deletes during a download goes away", async () => {
	const server = new FakeServer();
	const entry = poop();
	const user = await signIn(await browser(server, entry));
	const second = await browser(server);
	server.before.entriesArrive = () => server.deleteEntry(user, entry.id);
	await signIn(second);
	assert.deepEqual(second.store.entries, []);
});

// Several tabs of one browser

/** Two tabs that are signed in. Each change in one is told to the other, as in main.tsx. */
async function twoTabs(server, entry, locks) {
	const app = await browser(server, entry);
	await signIn(app);
	const tabs = [await app.restart(locks?.()), await app.restart(locks?.())];
	for (const [tab, other] of [tabs, tabs.toReversed()]) tab.store.onCommit = () => { void other.store.reload(); };
	return tabs;
}

test("a download never writes its older log over an edit that another tab made and uploaded in the meantime", async () => {
	const server = new FakeServer();
	const [entry, removed] = [poop(), poop({ at: earlier + 1000 })];
	const [tab, other] = await twoTabs(server, entry);
	await other.store.save(removed);
	await sync(other);
	const edited = poop({ id: entry.id, color: "green" });
	server.before.entriesArrive = async () => {
		await other.store.save(edited);
		await sync(other);
	};
	await sync(tab, true);
	await tab.store.reload();
	assert.deepEqual(tab.store.entries, [removed, edited]);
	assert.deepEqual(backupOf(server, "Alex"), only(edited, removed));
	// What another device saved in the meantime still arrives.
	const onPhone = poop({ id: entry.id, color: "yellow" });
	server.people.get(tab.account.owner).entries.set(entry.id, onPhone);
	await sync(tab, true);
	assert.deepEqual(tab.store.entries, [removed, onPhone]);
});

test("an upload sends what the log holds at that moment, and nothing that another tab already sent", async () => {
	const server = new FakeServer();
	const [first, second] = [poop(), poop({ at: earlier + 1000 })];
	const [tab, other] = await twoTabs(server, first);
	await tab.store.save(first);
	await tab.store.save(second);
	const edits = [first, second].map(({ id }) => poop({ id, color: "green" }));
	server.uploads.length = 0;
	server.before.upload = async () => {
		for (const edit of edits) await other.store.save(edit);
		await sync(other);
	};
	await sync(tab);
	// The first request was on its way already. Only the lock below can stop that one.
	assert.equal(server.uploads.length, 3);
});

test("only one tab at a time talks to the backup, and the edit of the other one wins", async () => {
	const server = new FakeServer();
	const entry = poop();
	const [tab, other] = await twoTabs(server, entry, () => tabLock());
	await tab.store.save(poop({ id: entry.id, color: "yellow" }));
	const edited = poop({ id: entry.id, color: "green" });
	let whileWaiting;
	server.before.upload = async () => {
		await other.store.save(edited);
		other.account.sync();
		await soon();
		whileWaiting = other.account.backup.kind;
	};
	await sync(tab);
	await other.account.waitForSync();
	assert.equal(whileWaiting, "running");
	await soon();
	assert.deepEqual(backupOf(server, "Alex"), only(edited));
	assert.deepEqual([other.store.waitingCount, other.account.backup.kind], [0, "done"]);
});

test("a tab that hangs loses its turn, stops, and tries again later", async () => {
	const server = new FakeServer();
	const entry = poop();
	const [tab, other] = await twoTabs(server, entry, () => tabLock(10));
	await tab.store.save(poop({ id: entry.id, color: "yellow" }));
	let wakeUp;
	// The phone sends this tab to sleep before the request leaves.
	server.before.upload = () => new Promise((done, fail) => { wakeUp = () => fail(new ServerError("noConnection")); });
	tab.account.sync(true);
	await soon();
	const edited = poop({ id: entry.id, color: "green" });
	await other.store.save(edited);
	await sync(other);
	assert.deepEqual(backupOf(server, "Alex"), only(edited));
	wakeUp();
	for (let turn = 0; turn < 3; turn++) { await tab.account.waitForSync(); await soon(); }
	assert.equal(tab.account.backup.kind, "done");
	assert.deepEqual(backupOf(server, "Alex"), only(edited));
	assert.deepEqual([tab.store.entries, tab.store.waitingCount], [[edited], 0]);
});

test("a tab knows that it lost its turn", async () => {
	const lock = tabLock(10);
	const stop = new AbortController();
	let end;
	const first = lock(stop, () => new Promise((done) => { end = done; }));
	assert.equal(await lock(new AbortController(), async () => {}), true);
	await soon();
	assert.ok(stop.signal.aborted);
	end();
	assert.equal(await first, false);
});

test("a slow tab that still works keeps its turn", async () => {
	const server = new FakeServer();
	const entries = Array.from({ length: 12 }, (_, index) => poop({ at: earlier + index * 1000 }));
	const [tab, other] = await twoTabs(server, poop(), () => tabLock(100));
	for (const entry of entries) await tab.store.save(entry);
	const slow = () => { server.before.upload = async () => { slow(); await new Promise((done) => setTimeout(done, 30)); }; };
	slow();
	const count = server.uploads.length;
	await Promise.all([sync(tab), sync(other)]);
	assert.equal(server.uploads.length, count + entries.length);
});

test("a sign-out while a tab waits for its turn ends the wait, and the next person gets a backup", async () => {
	const server = new FakeServer();
	const [tab, other] = await twoTabs(server, poop(), () => tabLock());
	let release;
	server.before.profileArrives = () => new Promise((done) => { release = done; });
	tab.account.sync();
	await soon();
	other.account.sync();
	await soon();
	await other.account.signOut(true);
	await other.account.signIn(google("Bo"));
	await other.account.answerName("Bo");
	await other.store.save(poop({ color: "green" }));
	release();
	for (const { account } of [tab, other, tab, other]) { await account.waitForSync(); await soon(); }
	assert.deepEqual(Object.values(backupOf(server, "Bo")).map(({ poop }) => poop.color), ["green"]);
	assert.equal(Object.keys(backupOf(server, "Alex")).length, 1);
	assert.deepEqual([other.account.phase, other.account.backup.kind], ["signedIn", "done"]);
});

test("a browser without locks, or one that refuses them, still makes a backup", async () => {
	for (const locks of [null, { request: async () => { throw new DOMException("no", "SecurityError"); } }]) {
		const server = new FakeServer();
		const entry = poop();
		const [tab] = await twoTabs(server, entry, () => tabLock(90, locks));
		await tab.store.save(poop({ id: entry.id, color: "green" }));
		await sync(tab);
		assert.deepEqual([tab.account.backup.kind, tab.store.waitingCount], ["done", 0]);
	}
});

// Failures

test("with no network the log keeps working and the upload happens later", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	await signIn(app);
	server.failure = "noConnection";
	const entry = poop();
	await app.store.save(entry);
	await sync(app);
	assert.equal(app.account.backup.kind, "waitingForConnection");
	assert.equal(app.store.waitingCount, 1);
	assert.equal(app.account.phase, "signedIn");
	server.failure = null;
	await app.account.appOpened();
	await app.account.waitForSync();
	assert.deepEqual(backupOf(server, "Alex"), only(entry));
	assert.equal(app.account.backup.kind, "done");
});

test("an expired login pauses the backup, and signing in again continues it", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	await signIn(app);
	server.user = null;
	const entry = poop();
	await app.store.save(entry);
	await sync(app);
	assert.equal(app.account.phase, "signedOut");
	assert.ok(app.account.isBackupPaused);
	await signIn(app);
	assert.deepEqual(backupOf(server, "Alex"), only(entry));
});

test("an edit made during its own upload is uploaded too", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	await signIn(app);
	const entry = poop();
	const edited = poop({ id: entry.id, color: "green" });
	await app.store.save(entry);
	server.before.upload = () => app.store.save(edited);
	await sync(app);
	assert.deepEqual(backupOf(server, "Alex"), only(edited));
	assert.equal(app.store.waitingCount, 0);
});

test("a lost answer leads to a repeated upload and no duplicate", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	await signIn(app);
	const entry = poop();
	await app.store.save(entry);
	server.losesAnswers = true;
	await sync(app);
	assert.equal(app.store.waitingCount, 1);
	server.losesAnswers = false;
	await sync(app);
	assert.equal(server.uploads.length, 2);
	assert.deepEqual(backupOf(server, "Alex"), only(entry));
	assert.equal(app.store.waitingCount, 0);
});

test("a tab that closed halfway finishes the upload the next time", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop(), poop({ at: earlier + 1000 }), poop({ at: earlier + 2000 }));
	server.before.upload = () => { server.before.upload = () => fail("unavailable"); };
	await signIn(app);
	assert.equal(app.account.backup.kind, "failed");
	assert.equal(app.store.waitingCount, 2);
	const again = await app.restart();
	assert.equal(again.account.phase, "signedIn");
	await again.account.appOpened();
	await again.account.waitForSync();
	assert.equal(Object.keys(backupOf(server, "Alex")).length, 3);
	assert.equal(again.store.waitingCount, 0);
});

test("one refused log does not stop the others", async () => {
	const server = new FakeServer();
	const [bad, good] = [poop(), poop({ at: earlier + 1000 })];
	server.refused.add(bad.id);
	const app = await browser(server, bad, good);
	await signIn(app);
	assert.deepEqual(backupOf(server, "Alex"), only(good));
	assert.equal(app.account.backup.kind, "failed");
	assert.equal(app.store.waitingCount, 1);
	assert.deepEqual(app.store.entries, [good, bad]);
});

test("an edit that the server refuses stays here, also after a download of the old log", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	await signIn(app);
	server.refused.add(entry.id);
	const edited = poop({ id: entry.id, color: "green" });
	await app.store.save(edited);
	await sync(app, true);
	assert.deepEqual(app.store.entries, [edited]);
	assert.equal(app.store.waitingCount, 1);
});

test("friends hear about a new poop, but not about old ones or check-ins", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop({ at: Date.now() - 7_200_000 }), checkIn(["fever"], { at: Date.now() }));
	await signIn(app);
	assert.equal(server.notifications, 0);
	await app.store.save(poop({ at: Date.now() }));
	await sync(app);
	assert.equal(server.notifications, 1);
});

test("the time zone follows the browser", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	const user = await signIn(app);
	server.people.get(user).profile.timeZone = "Pacific/Kiritimati";
	await app.account.appOpened();
	await app.account.waitForSync();
	assert.equal(server.people.get(user).profile.timeZone, timeZone);
});

// Name and pause

test("a new name shows only after the server saved it", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	await rejects(app.account.changeName("Sam"), "signedOut");
	await signIn(app);
	for (const problem of ["nameNotAllowed", "noConnection", "signedOut", "unavailable"]) {
		server.failure = problem;
		await rejects(app.account.changeName("Sam"), problem);
		assert.equal(app.account.profile.name, "Alex");
	}
	server.failure = null;
	server.losesAnswers = true;
	await rejects(app.account.changeName("Sam"), "noConnection");
	assert.equal(app.account.profile.name, "Alex");
	server.losesAnswers = false;
	await sync(app);
	assert.equal(app.account.profile.name, "Sam");
	server.before.profileArrives = () => app.account.changeName("Max");
	await sync(app);
	assert.equal(app.account.profile.name, "Max", "an older answer must not bring the old name back");
});

test("the app never claims a pause that it cannot check", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	const user = await signIn(app);
	const isPaused = () => app.account.profile.isSharingPaused;
	await app.account.setSharingPaused(true);
	assert.equal(server.people.get(user).profile.isSharingPaused, true);
	server.before.profileArrives = () => app.account.setSharingPaused(false);
	await sync(app);
	assert.equal(isPaused(), false, "a slow backup must not bring the old pause back");
	server.losesAnswers = true;
	await app.account.setSharingPaused(true);
	assert.equal(isPaused(), true);
	server.readFailure = "noConnection";
	await rejects(app.account.setSharingPaused(false), "noConnection");
	assert.equal(isPaused(), false);
	server.failure = "noConnection";
	await rejects(app.account.setSharingPaused(true), "noConnection");
	assert.equal(isPaused(), false);
	assert.equal(app.account.isChangingPause, false);
});

// Changing accounts

test("someone else's account never receives this log", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	await signIn(app);
	await app.account.signOut(false);
	const whileSignedOut = poop({ at: earlier + 5000 });
	await app.store.save(whileSignedOut);
	await sync(app);
	await app.account.signIn(google("Bo"));
	assert.equal(app.account.question.kind, "replaceLog");
	assert.equal(app.account.lastLogin, "google");
	await app.account.appOpened();
	await app.account.cancelSignIn();
	assert.deepEqual(backupOf(server, "Bo"), {});
	assert.deepEqual(app.store.entries, [whileSignedOut, entry]);
	await signIn(app);
	assert.equal(Object.keys(backupOf(server, "Alex")).length, 2);
});

test("replacing the log removes it before the other person's log arrives", async () => {
	const server = new FakeServer();
	const [alexs, bos] = [poop(), poop({ at: earlier + 7000 })];
	await signIn(await browser(server, bos), "Bo");
	const app = await browser(server, alexs);
	await signIn(app);
	await app.account.signOut(false);
	await app.account.signIn(google("Bo"));
	await app.account.answerReplaceLog();
	await app.account.waitForSync();
	assert.deepEqual(app.store.entries, [bos]);
	assert.deepEqual(backupOf(server, "Bo"), only(bos));
	assert.deepEqual(backupOf(server, "Alex"), only(alexs));
});

test("the log stays until the new person finishes signing up", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	await signIn(app);
	await app.account.signOut(false);
	await app.account.signIn(google("Bo"));
	await app.account.answerReplaceLog();
	assert.deepEqual(app.account.question, { kind: "name", suggestion: "Bo" });
	await app.account.cancelSignIn();
	assert.deepEqual(app.store.entries, [entry]);
});

test("signing out can delete the log here, and the backup stays", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	await signIn(app);
	await app.account.signOut(true);
	assert.deepEqual(app.store.entries, []);
	assert.equal(app.store.waitingCount, 0);
	assert.deepEqual(backupOf(server, "Alex"), only(entry));
	await signIn(app, "Bo");
	assert.deepEqual(app.store.entries, []);
});

test("signing out during an upload stops it", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	await signIn(app);
	for (const offset of [0, 1, 2]) await app.store.save(poop({ at: earlier + offset * 1000 }));
	let signedOut;
	server.before.upload = async () => {
		signedOut = app.account.signOut(false);
		await new Promise((done) => setTimeout(done, 20));
	};
	await sync(app);
	await signedOut;
	assert.equal(server.uploads.length, 1);
	assert.equal(app.store.waitingCount, 2);
	assert.equal(app.account.phase, "signedOut");
});

for (const erasingLog of [true, false]) test(`the tab can close right after a sign-out, also while the network hangs (${erasingLog ? "the log goes" : "the log stays"})`, async () => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	await signIn(app);
	server.before.upload = never;
	await app.store.save(poop());
	await soon();
	server.before.signOutArrives = never;
	let otherTabsKnow = false;
	app.account.onOwnerChange = () => { otherTabsKnow = true; };
	void app.account.signOut(erasingLog);
	await soon();
	assert.ok(otherTabsKnow);
	assert.deepEqual([app.account.phase, app.account.profile], ["signedOut", null]);
	assert.equal(server.user, null);
	const next = await app.restart();
	assert.equal(next.account.phase, "signedOut");
	assert.equal(next.store.entries.length, erasingLog ? 0 : 2);
});

test("an answer that comes after a sign-out changes nothing, and the next person gets a backup", async () => {
	for (const late of ["profileArrives", "timeZoneArrives", "upload", "download"]) {
		const server = new FakeServer();
		const app = await browser(server);
		const alex = await signIn(app);
		if (late === "timeZoneArrives") server.people.get(alex).profile.timeZone = "Etc/GMT+12";
		let release;
		const isWaiting = new Promise((waits) => {
			server.before[late] = () => { waits(); return new Promise((done) => { release = done; }); };
		});
		await app.store.save(poop());
		app.account.sync(true);
		await isWaiting;
		await app.account.signOut(true);
		await app.account.signIn(google("Bo"));
		await app.account.answerName("Bo");
		await app.store.save(poop({ color: "green" }));
		release();
		for (let turn = 0; turn < 3; turn++) { await app.account.waitForSync(); await soon(); }
		assert.deepEqual([app.account.phase, app.account.profile.name, app.account.backup.kind, app.account.accountDisappeared], ["signedIn", "Bo", "done", false], late);
		assert.deepEqual(app.store.entries.map(({ poop }) => poop.color), ["green"], late);
		assert.deepEqual(Object.values(backupOf(server, "Bo")).map(({ poop }) => poop.color), ["green"], late);
	}
});

test("a sign-out removes the login first, so a tab that closes before the log is gone leaves nobody signed in", async (t) => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	await signIn(app);
	let loginAtErase;
	t.mock.method(app.store, "eraseLog", () => { loginAtErase = server.user; return never(); });
	void app.account.signOut(true);
	// In the same moment as the tap.
	assert.deepEqual([loginAtErase, server.user, app.account.phase], [null, null, "signedOut"]);
	const next = await app.restart();
	await next.account.appOpened();
	assert.equal(next.account.phase, "signedOut");
});

test("if the log cannot be deleted, the person hears it, and is signed out anyway", async (t) => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	await signIn(app);
	let otherTabsKnow = false;
	app.account.onOwnerChange = () => { otherTabsKnow = true; };
	t.mock.method(app.store, "eraseLog", async () => { throw new Error("full"); }, { times: 1 });
	await app.account.signOut(true);
	assert.deepEqual([app.account.phase, server.user, app.account.logWasNotErased, otherTabsKnow], ["signedOut", null, true, true]);
	assert.deepEqual(app.store.entries, [entry]);
	t.mock.method(app.store, "eraseLog", async () => { throw new Error("full"); }, { times: 1 });
	await app.account.eraseLogAgain();
	assert.equal(app.account.logWasNotErased, true);
	await app.account.eraseLogAgain();
	assert.deepEqual([app.account.logWasNotErased, app.store.entries.length, app.store.owner], [false, 0, null]);
	// Someone else can sign in, and gets an empty log.
	await signIn(app, "Bo");
	assert.deepEqual(app.store.entries, []);
	assert.deepEqual(backupOf(server, "Alex"), only(entry));
});

// Deleting the account

test("deleting the account keeps the log here, and it can join a new account", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	const user = await signIn(app);
	await app.account.deleteAccount();
	assert.equal(server.people.has(user), false);
	assert.equal(server.user, null);
	assert.deepEqual([app.account.phase, app.account.isBackupPaused, app.account.lastLogin], ["signedOut", false, null]);
	assert.deepEqual(app.store.entries, [entry]);
	await signIn(app, "Bo");
	assert.deepEqual(backupOf(server, "Bo"), only(entry));
});

test("before a deletion the whole log comes here, or the app says that it may be incomplete", async () => {
	const server = new FakeServer();
	const [readable, unreadable] = [poop(), poop()];
	const old = await browser(server, readable, unreadable);
	await signIn(old);
	const app = await browser(server);
	server.before.download = () => fail("noConnection");
	await signIn(app);
	server.before.download = () => fail("noConnection");
	assert.equal(await app.account.downloadWholeLog(), false);
	server.unreadable.add(unreadable.id);
	assert.equal(await app.account.downloadWholeLog(), false);
	assert.deepEqual(app.store.entries, [readable]);
	server.people.get(server.user).deleted.add(unreadable.id);
	assert.equal(await app.account.downloadWholeLog(), true);
});

test("a failed deletion changes nothing", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	await signIn(app);
	server.failure = "unavailable";
	await rejects(app.account.deleteAccount(), "unavailable");
	assert.equal(app.account.phase, "signedIn");
	assert.notEqual(app.store.owner, null);
	assert.deepEqual(app.store.entries, [entry]);
	await app.account.waitForSync();
	server.failure = null;
	await sync(app);
	server.user = null;
	await sync(app);
	await app.account.signIn(google("Bo"));
	assert.equal(app.account.question.kind, "replaceLog");
});

test("the tab can close during a deletion, and nobody is signed in afterwards", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	const user = await signIn(app);
	server.before.upload = never;
	await app.store.save(poop());
	await soon();
	server.before.deletionArrives = never;
	void app.account.deleteAccount();
	await soon();
	const next = await app.restart();
	assert.deepEqual([server.user, next.account.phase], [null, "signedOut"]);
	// The page promises that the log stays until the person decides.
	assert.equal(next.store.entries.length, 2);
	assert.equal(next.store.owner, user);
});

test("a finished deletion does not wait for the sign-out", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	await signIn(app);
	server.before.signOutArrives = never;
	let otherTabsKnow = false;
	app.account.onOwnerChange = () => { otherTabsKnow = true; };
	let isDeleted = false;
	void app.account.deleteAccount().then(() => { isDeleted = true; });
	await soon();
	assert.deepEqual([isDeleted, otherTabsKnow, server.user, app.store.owner], [true, true, null, null]);
});

test("a deletion counts as done if only the answer got lost", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	await signIn(app);
	server.losesAnswers = true;
	await app.account.deleteAccount();
	assert.equal(app.account.phase, "signedOut");
	assert.equal(app.store.entries.length, 1);
});

async function deleteWithoutAnswer(server, app) {
	Object.assign(server, { losesAnswers: true, readFailure: "noConnection" });
	await rejects(app.account.deleteAccount(), "noConnection");
	await app.account.waitForSync();
	assert.equal(app.account.phase, "signedIn");
	Object.assign(server, { losesAnswers: false, readFailure: null });
}

test("a second try after a lost answer finds that the account is already deleted", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	await signIn(app);
	await deleteWithoutAnswer(server, app);
	await app.account.appOpened();
	await app.account.waitForSync();
	assert.ok(app.account.accountDisappeared);
	await app.account.deleteAccount();
	assert.equal(app.store.owner, null);
});

test("if the tab closes during a deletion, the log can join a new account even after the login ended", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	await signIn(app);
	await deleteWithoutAnswer(server, app);
	server.user = null;
	server.users.clear();
	const { account, store } = await app.restart();
	await account.appOpened();
	assert.equal(account.phase, "signedOut");
	await account.signIn(google("Alex"));
	assert.equal(account.question.kind, "keepLog");
	await account.answerKeepLog();
	assert.deepEqual(account.question, { kind: "name", suggestion: "Alex" });
	await account.answerName("Alex");
	await account.waitForSync();
	assert.equal(account.phase, "signedIn");
	assert.deepEqual(store.entries, [entry]);
	assert.deepEqual(backupOf(server, "Alex"), only(entry));
});

test("a log never joins someone else's account without a yes, even if a deletion never reached the server", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	const alex = await signIn(app);
	server.failure = "noConnection";
	await rejects(app.account.deleteAccount(), "noConnection");
	await app.account.waitForSync();
	Object.assign(server, { failure: null, user: null });
	await sync(app);
	await app.account.signIn(google("Bo"));
	assert.equal(app.account.question.kind, "keepLog");
	await app.account.cancelSignIn();
	assert.equal(app.store.owner, alex);
	assert.deepEqual(app.store.entries, [entry]);
	await app.account.signIn(google("Bo"));
	await app.account.answerReplaceLog();
	await app.account.answerName("Bo");
	await app.account.waitForSync();
	assert.deepEqual(app.store.entries, []);
	assert.deepEqual(backupOf(server, "Bo"), {});
	assert.deepEqual(backupOf(server, "Alex"), only(entry));
});

test("signing out after a deletion without an answer leaves the log with its account", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	await signIn(app);
	server.failure = "noConnection";
	await rejects(app.account.deleteAccount(), "noConnection");
	await app.account.signOut(false);
	server.failure = null;
	await app.account.signIn(google("Bo"));
	assert.equal(app.account.question.kind, "replaceLog");
});

test("an account deleted on another device leaves the log here", async () => {
	const server = new FakeServer();
	const entry = poop();
	const app = await browser(server, entry);
	const user = await signIn(app);
	server.people.get(user).profile = null;
	await app.account.appOpened();
	await app.account.waitForSync();
	assert.equal(app.account.phase, "signedOut");
	assert.ok(app.account.accountDisappeared);
	assert.deepEqual(app.store.entries, [entry]);
	assert.equal(app.store.owner, null);
});

test("a sign-in while a deleted account still signs out backs up the log", async () => {
	const server = new FakeServer();
	const app = await browser(server, poop());
	server.people.get(await signIn(app)).profile = null;
	const isSignedIn = new Promise((done) => {
		server.before.signOutArrives = async () => {
			await app.account.signIn(google("Bo"));
			await app.account.answerName("Bo");
			done();
		};
	});
	await app.account.appOpened();
	await isSignedIn;
	await app.account.waitForSync();
	await app.account.waitForSync();
	assert.equal(app.account.phase, "signedIn");
	assert.equal(Object.keys(backupOf(server, "Bo")).length, 1);
});

// Email and password

const email = "alex@example.com";
const withPassword = (password) => ({ kind: "email", email, password });
const withCode = (server, newPassword, purpose = "newAccount") => ({ kind: "email", email, code: server.codes.get(email), newPassword, purpose });

async function newEmailAccount(server, password = "password-1") {
	const app = await browser(server);
	await app.account.signUp(email, password);
	await app.account.signIn(withCode(server, password));
	assert.deepEqual(app.account.question, { kind: "name", suggestion: "" });
	await app.account.answerName("Alex");
	await app.account.waitForSync();
	await app.account.signOut(false);
	return app;
}

test("an email works only after the code", async () => {
	const server = new FakeServer();
	const { account } = await browser(server);
	await account.signUp(email, "password-1");
	await rejects(account.signIn(withPassword("password-1")), "emailNotConfirmed");
	await rejects(account.signIn({ ...withCode(server, "password-1"), code: "0000000000" }), "wrongCode");
	assert.equal(server.user, null);
	assert.equal(server.people.size, 0);
	await account.signIn(withCode(server, "password-1"));
	await account.answerName("Alex");
	assert.equal(account.lastLogin, "email");
	await account.signOut(false);
	await rejects(account.signIn(withPassword("password-2")), "wrongEmailOrPassword");
	await account.signIn(withPassword("password-1"));
	assert.equal(account.phase, "signedIn");
});

test("a person who signed up with your email first gets no working password", async () => {
	const server = new FakeServer();
	await (await browser(server)).account.signUp(email, "their-password");
	const { account } = await browser(server);
	await account.signUp(email, "my-password");
	server.before.passwordIsSaved = () => fail("passwordNotSaved");
	await rejects(account.signIn(withCode(server, "my-password")), "passwordNotSaved");
	assert.deepEqual([account.phase, server.user, server.passwords.has(email)], ["signedOut", null, false]);
	await account.sendCode(email, "forgottenPassword");
	await account.signIn(withCode(server, "my-password", "forgottenPassword"));
	assert.equal(server.passwords.get(email), "my-password");
});

test("signing up twice sends no code and says nothing", async () => {
	const server = new FakeServer();
	const { account } = await newEmailAccount(server);
	await account.signUp(email, "password-2");
	await account.sendCode("nobody@example.com", "forgottenPassword");
	assert.equal(server.codes.size, 0);
	assert.equal(server.passwords.get(email), "password-1");
});

test("a code from an email sets a new password, and a reset that fails halfway signs out", async () => {
	const server = new FakeServer();
	const { account } = await newEmailAccount(server);
	await account.sendCode(email, "forgottenPassword");
	server.before.passwordIsSaved = () => fail("passwordNotSaved");
	await rejects(account.signIn(withCode(server, "password-2", "forgottenPassword")), "passwordNotSaved");
	assert.deepEqual([account.phase, server.user, server.passwords.get(email)], ["signedOut", null, "password-1"]);
	await account.sendCode(email, "forgottenPassword");
	await account.signIn(withCode(server, "password-2", "forgottenPassword"));
	assert.equal(account.phase, "signedIn");
	assert.equal(server.passwords.get(email), "password-2");
});

test("a new sign-in waits until the one before it is gone", async () => {
	const server = new FakeServer();
	const { account } = await browser(server);
	await account.signIn(google("Alex"));
	server.before.signOutArrives = async () => {
		await account.signIn(google("Bo"));
		assert.equal(account.question, null);
	};
	await account.cancelSignIn();
	assert.equal(server.user, null);
	await account.signIn(google("Bo"));
	assert.equal(account.question.kind, "name");
});

test("if the tab closes during a reset, the login is dropped at the next start", async () => {
	const server = new FakeServer();
	const app = await newEmailAccount(server);
	await app.account.sendCode(email, "forgottenPassword");
	server.before.passwordIsSaved = async () => {
		assert.equal(server.user, app.store.owner);
		const { account } = await app.restart();
		assert.equal(account.phase, "signedOut");
		await account.appOpened();
		assert.equal(server.user, null);
		fail("passwordNotSaved");
	};
	await rejects(app.account.signIn(withCode(server, "password-2", "forgottenPassword")), "passwordNotSaved");
	const { account } = await app.restart();
	await account.signIn(withPassword("password-1"));
	assert.equal((await app.restart()).account.phase, "signedIn");
});

test("the app knows if an account also uses Apple", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	const user = await signIn(app);
	assert.equal(await app.account.usesApple(), false);
	server.kinds.get(user).add("apple");
	assert.equal(await app.account.usesApple(), true);
});
