// The same checks as FriendsTests.swift in the iPhone app.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeServer, browser, fail, signIn } from "./fakes.mjs";

const rejects = (promise, problem) => assert.rejects(promise, { problem });

/** Alex is signed in, and Bo is a friend. */
async function alexAndBo() {
	const server = new FakeServer();
	const app = await browser(server);
	const alex = await signIn(app);
	const id = server.addPerson("Bo");
	server.befriend(alex, id);
	await app.friends.refresh();
	return { ...app, app, server, alex, bo: app.friends.friend(id) };
}

test("a friend who paused looks the same as one who switched you off", async () => {
	const { friends, server, alex, bo } = await alexAndBo();
	assert.deepEqual(bo.sharing, { kind: "times", poops: [], last: null });
	server.people.get(bo.id).profile.isSharingPaused = true;
	await friends.refresh();
	const paused = friends.list;
	server.people.get(bo.id).profile.isSharingPaused = false;
	server.levels.get(bo.id).set(alex, "off");
	await friends.refresh();
	assert.deepEqual(friends.list, paused);
	assert.deepEqual(friends.friend(bo.id).sharing, { kind: "nothing" });
});

test("the last answer stays while there is no connection", async () => {
	const { friends, server } = await alexAndBo();
	const { list, loadedAt } = friends;
	server.failure = "noConnection";
	await friends.refresh();
	assert.equal(friends.list, list);
	assert.equal(friends.loadedAt, loadedAt);
	assert.equal(friends.refreshProblem, "noConnection");
	server.failure = null;
	await friends.refresh();
	assert.equal(friends.refreshProblem, null);
});

test("signing out hides friends, and a new person never sees them", async () => {
	const { app, friends, server } = await alexAndBo();
	await app.account.signOut(true);
	assert.equal(friends.list, null);
	await friends.accountChanged();
	server.before.friendsArrive = () => fail("noConnection");
	await signIn(app, "Cy");
	assert.equal(friends.list, null);
	assert.equal(friends.refreshProblem, "noConnection");
});

test("an answer that arrives after the sign-out is dropped", async () => {
	const { app, friends, server } = await alexAndBo();
	server.before.friendsArrive = async () => {
		await app.account.signOut(true);
		await signIn(app, "Cy");
	};
	await friends.refresh();
	assert.deepEqual(friends.list, []);
});

test("a level shows after the server has it, and a failed one goes back", async () => {
	const { friends, server, alex, bo } = await alexAndBo();
	await friends.setLevel(bo, "off");
	assert.equal(server.levels.get(alex).get(bo.id), "off");
	assert.equal(friends.friend(bo.id).myLevel, "off");
	server.failure = "noConnection";
	await rejects(friends.setLevel(bo, "times"), "noConnection");
	server.failure = null;
	await friends.refresh();
	assert.equal(friends.friend(bo.id).myLevel, "off");
	assert.equal(friends.levelChanges.size, 0);
	server.losesAnswers = true;
	await friends.setLevel(friends.friend(bo.id), "yes_no");
	assert.equal(friends.friend(bo.id).myLevel, "yes_no");
});

test("when nobody can say which level is saved, the app shows the one that shares more", async () => {
	const { friends, server, bo } = await alexAndBo();
	Object.assign(server, { losesAnswers: true, readFailure: "noConnection" });
	await rejects(friends.setLevel(bo, "details"), "noConnection");
	assert.equal(friends.friend(bo.id).myLevel, "details");
	await rejects(friends.setLevel(friends.friend(bo.id), "off"), "noConnection");
	assert.equal(friends.friend(bo.id).myLevel, "details");
});

test("a slow refresh does not bring the old level back", async () => {
	const { friends, server, bo } = await alexAndBo();
	server.before.friendsArrive = () => friends.setLevel(bo, "off");
	await friends.refresh();
	assert.equal(friends.friend(bo.id).myLevel, "off");
});

test("removing works for both, and a failed remove or block keeps the friend and no name", async () => {
	const { friends, settings, server, alex, bo } = await alexAndBo();
	server.failure = "noConnection";
	await rejects(friends.remove(bo), "noConnection");
	await rejects(friends.block(bo), "noConnection");
	assert.deepEqual(friends.list.map(({ id }) => id), [bo.id]);
	assert.deepEqual(settings.blockedNames(alex), {});
	server.failure = null;
	assert.deepEqual(await friends.blockedPeople(), []);
	assert.deepEqual(settings.blockedNames(alex), {});
	await friends.remove(bo);
	assert.deepEqual(friends.list, []);
	assert.equal(server.levels.get(bo.id).has(alex), false);
});

test("a block without an answer still has a name later", async () => {
	const { friends, server, bo } = await alexAndBo();
	Object.assign(server, { losesAnswers: true, readFailure: "noConnection" });
	await rejects(friends.block(bo), "noConnection");
	server.readFailure = null;
	assert.deepEqual(await friends.blockedPeople(), [{ id: bo.id, name: "Bo" }]);
});

test("a blocked person cannot be added again until unblocked, and the name belongs to one account", async () => {
	const { app, friends, settings, server, alex, bo } = await alexAndBo();
	await friends.block(bo);
	assert.deepEqual(friends.list, []);
	const blocked = await friends.blockedPeople();
	assert.deepEqual(blocked, [{ id: bo.id, name: "Bo" }]);
	server.invites.set("code", bo.id);
	await rejects(friends.accept("code"), "refused");
	await friends.unblock(blocked[0]);
	assert.deepEqual(await friends.blockedPeople(), []);
	assert.equal((await friends.accept("code")).name, "Bo");

	await friends.block(friends.friend(bo.id));
	await app.account.signOut(false);
	await friends.accountChanged();
	assert.deepEqual(settings.blockedNames(alex), { [bo.id]: "Bo" });
	await app.account.signIn({ kind: "google", idToken: "Cy", nonce: "n", name: "Cy" });
	await app.account.answerName("Cy");
	await friends.accountChanged();
	assert.deepEqual(settings.blockedNames(alex), {});
});

test("someone blocked on another device has no name, and people with a name come first", async () => {
	const { friends, server, alex, bo } = await alexAndBo();
	const other = server.addPerson("Di");
	server.blocks.set(alex, new Set([other]));
	assert.deepEqual(await friends.blockedPeople(), [{ id: other, name: null }]);
	await friends.block(bo);
	assert.deepEqual(await friends.blockedPeople(), [{ id: bo.id, name: "Bo" }, { id: other, name: null }]);
});

test("a report reaches the server and keeps the friend", async () => {
	const { friends, server, bo } = await alexAndBo();
	await friends.report(bo, "Rude name");
	assert.deepEqual(server.reports, ["Rude name"]);
	assert.equal(friends.list.length, 1);
});

test("an invite works once, for someone else, and ten open ones are the limit", async () => {
	const server = new FakeServer();
	const alex = await browser(server);
	const alexID = await signIn(alex);
	const code = await alex.friends.createInvite();
	await rejects(alex.friends.accept(code), "refused");
	for (let open = 1; open < 10; open++) await alex.friends.createInvite();
	await rejects(alex.friends.createInvite(), "refused");
	await alex.account.signOut(true);

	const bo = await browser(server);
	await rejects(bo.friends.accept(code), "signedOut");
	await signIn(bo, "Bo");
	const friend = await bo.friends.accept(code);
	assert.deepEqual([friend.id, friend.myLevel], [alexID, "times"]);
	await rejects(bo.friends.accept(code), "refused");
});

test("an invite that was accepted without an answer still counts", async () => {
	const server = new FakeServer();
	const app = await browser(server);
	await signIn(app);
	server.invites.set("code", server.addPerson("Bo"));
	server.losesAnswers = true;
	// The connection is gone until the next try.
	server.before.friendsArrive = () => { server.before.friendsArrive = () => fail("noConnection"); };
	await rejects(app.friends.accept("code"), "noConnection");
	server.losesAnswers = false;
	assert.equal((await app.friends.accept("code")).name, "Bo");
});
