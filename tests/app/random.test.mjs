// One person uses two browsers with two tabs each, at random: new logs, edits, and deletions, while tabs close at any moment, and
// answers are slow or get lost. Then everything works again, and every tab and the server must hold the last thing that the
// person did to each log. It uses the real storage and account code. The same seed gives the same steps.
// More of it: SEEDS=100-199 STEPS=1000 node --test tests/app/random.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { Account } from "../../src/app/account/account.ts";
import { ServerError } from "../../src/app/account/server.ts";
import { oneTabAtATime } from "../../src/app/account/syncLock.ts";
import { Database } from "../../src/app/storage/database.ts";
import { EntryStore } from "../../src/app/storage/entryStore.ts";
import { Settings } from "../../src/app/storage/settings.ts";
import { FakeServer, MemoryStorage, google, poop } from "./fakes.mjs";

const [firstSeed, lastSeed] = (process.env.SEEDS ?? "1-12").split("-").map(Number);
const stepCount = Number(process.env.STEPS ?? 150);

/** Numbers from 0 to 1 that depend only on the seed. */
function randomFrom(seed) {
	let state = Math.imul(seed, 2654435761);
	return () => {
		state = (state + 0x6D2B79F5) | 0;
		let mixed = Math.imul(state ^ (state >>> 15), state | 1);
		mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
	};
}

const pause = (milliseconds) => new Promise((done) => setTimeout(done, milliseconds));
const textOf = ({ poop, symptoms }) => `${poop.shape} ${poop.color} ${symptoms}`;
const shown = (entries) => Object.fromEntries([...entries].map((entry) => [entry.id, textOf(entry)]).sort(([a], [b]) => a < b ? -1 : 1));

async function run(seed) {
	const random = randomFrom(seed);
	const pick = (list) => list[Math.floor(random() * list.length)];
	const world = { isBroken: false };
	const people = new Map();
	const users = new Map();

	/** The server as one browser sees it, with its own login. */
	function connect() {
		const real = Object.assign(new FakeServer(), { people, users });
		return new Proxy(real, { get: (real, name) => {
			const value = real[name];
			if (typeof value !== "function") return value;
			if (name === "signedInUser" || name === "signOut") return value.bind(real);
			return async (...values) => {
				const [luck, before, after] = [random(), random() * 6, random() * 6];
				if (!world.isBroken) return value.apply(real, values);
				await pause(before);
				if (luck < 0.15) throw new ServerError("noConnection");
				const answer = await value.apply(real, values);
				await pause(after);
				if (luck < 0.3) throw new ServerError("noConnection");
				return answer;
			};
		} });
	}

	const browsers = [1, 2].map((number) => ({ number, factory: new IDBFactory(), storage: new MemoryStorage(), server: connect(), tabs: [], channels: [] }));
	async function openTab(browser) {
		const channel = new BroadcastChannel(`random-${seed}-${browser.number}`);
		browser.channels.push(channel);
		const store = await EntryStore.open(new Database(browser.factory));
		const lock = oneTabAtATime(navigator.locks, channel, { name: channel.name });
		const tab = { store, isClosed: false };
		// The browser gives the turn of a closed tab to the next one. A request that left it still arrives.
		const closed = new Promise((done) => { tab.close = () => { tab.isClosed = true; browser.tabs.splice(browser.tabs.indexOf(tab), 1); done(); }; });
		const never = new Promise(() => {});
		const server = new Proxy(browser.server, { get: (server, name) => typeof server[name] !== "function" || name === "signedInUser" ? server[name]
			: async (...values) => { const answer = await (tab.isClosed ? never : server[name](...values)); return tab.isClosed ? never : answer; } });
		tab.account = new Account(store, server, new Settings(browser.storage), undefined, async (stop, work) => {
			const hasEnded = await lock(stop, (isAlive) => Promise.race([work(isAlive), closed]));
			return tab.isClosed ? never : hasEnded;
		});
		store.onLogChange = () => tab.account.sync();
		store.onCommit = () => { for (const other of browser.tabs) if (other !== tab) void other.store.reload(); };
		browser.tabs.push(tab);
		return tab;
	}

	/** What the person did last, by log. Null means deleted. */
	const expected = new Map();
	async function step() {
		const browser = pick(browsers);
		const tab = pick(browser.tabs) ?? await openTab(browser);
		const { store, account } = tab;
		const luck = random();
		// The same person cannot change one log on two devices before they agree, because then nobody can say which one is right.
		const mine = store.entries.filter(({ id }) => parseInt(id[0], 16) % 2 === browser.number - 1);
		if (luck < 0.25) {
			const entry = poop({ at: 1_798_804_800_000 + expected.size * 1000 });
			await store.save(entry);
			expected.set(entry.id, textOf(entry));
		} else if (luck < 0.55 && mine.length) {
			const entry = pick(mine.slice(0, 5));
			const edited = { ...entry, poop: { ...entry.poop, shape: 1 + Math.floor(random() * 7) }, symptoms: random() < 0.5 ? ["fever"] : [] };
			if (expected.get(entry.id) === null) return;
			await store.save(edited);
			expected.set(entry.id, textOf(edited));
		} else if (luck < 0.62 && mine.length) {
			const { id } = pick(mine.slice(0, 5));
			await store.delete(id);
			expected.set(id, null);
		} else if (luck < 0.75) void account.appOpened();
		else if (luck < 0.8) world.isBroken = !world.isBroken;
		// Not during an upload: finding 1c of the bug hunt. An upload that a closed tab left behind can arrive last, and only the server could notice.
		else if (luck < 0.88 && !account.isBusy) tab.close();
		else if (luck < 0.93 && browser.tabs.length < 2) await openTab(browser);
		else await pause(random() * 8);
	}

	async function compare(when) {
		world.isBroken = false;
		for (const browser of browsers) if (browser.tabs.length === 0) await openTab(browser);
		const tabs = browsers.flatMap((browser) => browser.tabs);
		// A request from before can still fail in the first round. After the second, the server has everything, and after the third, every tab.
		for (let round = 0; round < 3; round++) for (const { account } of tabs) {
			account.sync(true);
			while (account.isBusy) await account.waitForSync();
		}
		const right = Object.fromEntries([...expected].filter(([, text]) => text !== null).sort(([a], [b]) => a < b ? -1 : 1));
		const [{ entries }] = people.values();
		assert.deepEqual(shown(entries.values()), right, `the server, ${when}`);
		for (const { store } of tabs) {
			await store.reload();
			assert.deepEqual(shown(store.entries), right, `a tab, ${when}`);
			assert.equal(store.waitingCount, 0, when);
		}
	}

	for (const browser of browsers) {
		const { account } = await openTab(browser);
		await account.signIn(google("Alex"));
		if (account.question) await account.answerName("Alex");
		await account.waitForSync();
	}
	try {
		for (let count = 1; count <= stepCount; count++) {
			await step();
			if (count % 25 === 0) await compare(`seed ${seed}, step ${count}`);
		}
	} finally {
		for (const { channels } of browsers) for (const channel of channels) channel.close();
	}
}

for (let seed = firstSeed; seed <= lastSeed; seed++) test(`random use of two browsers with two tabs loses nothing (seed ${seed})`, { concurrency: true }, () => run(seed));
