// A server in memory that follows the rules of the real one: rows belong to one person, repeated uploads replace,
// and a deleted ID never comes back. The same as FakeServer.swift and FakeFriends.swift.
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { Account } from "../../src/app/account/account.ts";
import { ServerError } from "../../src/app/account/server.ts";
import { Friends } from "../../src/app/friends/friends.ts";
import { dayOf } from "../../src/app/model/localDay.ts";
import { Database } from "../../src/app/storage/database.ts";
import { EntryStore } from "../../src/app/storage/entryStore.ts";
import { Settings } from "../../src/app/storage/settings.ts";

globalThis.IDBKeyRange ??= IDBKeyRange;

export const fail = (problem) => { throw new ServerError(problem); };
export const earlier = 1_798_804_800_000;
export const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const entry = (poop, { id = crypto.randomUUID(), at = earlier, symptoms = [], isOnPeriod = false }) => ({ id, poop, occurredAt: at, localDay: dayOf(at, timeZone), symptoms, isOnPeriod });
export const poop = ({ color = "brown", ...rest } = {}) => entry({ shape: 4, size: "medium", color, colorCause: null }, rest);
export const checkIn = (symptoms = ["fever"], rest = {}) => entry(null, { symptoms, ...rest });

export class MemoryStorage {
	values = new Map();
	getItem(key) { return this.values.get(key) ?? null; }
	setItem(key, value) { this.values.set(key, String(value)); }
	removeItem(key) { this.values.delete(key); }
}

export class FakeServer {
	/** Everyone with an account. */
	people = new Map();
	/** Who signs in: by the token of Google, or by email. */
	users = new Map();
	kinds = new Map();
	passwords = new Map();
	/** The newest code for each email. */
	codes = new Map();
	user = null;
	pageSize = 2;
	/** Every call fails with this. */
	failure = null;
	/** Reads fail with this, but changes still work. */
	readFailure = null;
	/** These calls reach the server, but the answer gets lost. */
	losesAnswers = false;
	refused = new Set();
	unreadable = new Set();
	uploads = [];
	notifications = 0;
	levels = new Map();
	times = new Map();
	invites = new Map();
	blocks = new Map();
	reports = [];
	/** Each runs once, at the moment that its name says. */
	before = {};

	async #at(moment) {
		const run = this.before[moment];
		delete this.before[moment];
		await run?.();
	}

	#check(owner) {
		if (this.failure) fail(this.failure);
		if (this.user !== owner) fail("signedOut");
	}
	#answer(value) { return this.losesAnswers ? fail("noConnection") : value; }

	signedInUser() { return this.user; }

	async signIn(login) {
		if (this.failure) fail(this.failure);
		if (login.kind === "google") return this.#start(login.idToken, "google");
		if ("password" in login) {
			if (this.passwords.get(login.email) !== login.password) fail("wrongEmailOrPassword");
			if (!this.users.has(login.email)) fail("emailNotConfirmed");
			return this.#start(login.email, "email");
		}
		if (this.codes.get(login.email) !== login.code) fail("wrongCode");
		this.codes.delete(login.email);
		// It can be from someone who signed up with an email that is not theirs.
		if (login.purpose === "newAccount") this.passwords.delete(login.email);
		const user = this.#start(login.email, "email");
		await this.#at("passwordIsSaved");
		this.passwords.set(login.email, login.newPassword);
		return user;
	}

	#start(key, kind) {
		const user = this.users.get(key) ?? crypto.randomUUID();
		this.users.set(key, user);
		this.kinds.set(user, new Set([...this.kinds.get(user) ?? [], kind]));
		if (!this.people.has(user)) this.people.set(user, { profile: null, entries: new Map(), deleted: new Set() });
		this.user = user;
		return user;
	}

	async signUp(email, password) {
		if (this.failure) fail(this.failure);
		if (this.users.has(email)) return;
		// Like the real server, a second sign-up does not change the password.
		if (!this.passwords.has(email)) this.passwords.set(email, password);
		this.codes.set(email, this.#newCode());
	}

	async sendCode(email, purpose) {
		if (this.failure) fail(this.failure);
		const isConfirmed = this.users.has(email);
		if (purpose === "newAccount" ? !isConfirmed && this.passwords.has(email) : isConfirmed) this.codes.set(email, this.#newCode());
	}

	#newCode() { return String(1_000_000_000 + Math.floor(Math.random() * 8_999_999_999)); }

	async loginKinds() { return [...this.kinds.get(this.user) ?? []]; }

	async signOut() {
		this.user = null;
		await this.#at("signOutArrives");
	}

	async profile(owner) {
		this.#check(owner);
		if (this.readFailure) fail(this.readFailure);
		const answer = this.people.get(owner)?.profile ?? null;
		await this.#at("profileArrives");
		return answer;
	}

	#edit(owner, change) {
		this.#check(owner);
		const person = this.people.get(owner);
		person.profile = { isSharingPaused: false, ...person.profile, ...change };
	}
	async saveProfile(owner, name, timeZone) { this.#edit(owner, { name, timeZone }); }
	async saveName(owner, name) { return this.#answer(this.#edit(owner, { name })); }
	async saveTimeZone(owner, timeZone) {
		this.#edit(owner, { timeZone });
		await this.#at("timeZoneArrives");
	}
	async saveSharingPaused(owner, isSharingPaused) { return this.#answer(this.#edit(owner, { isSharingPaused })); }

	async upload(owner, entry) {
		this.#check(owner);
		await this.#at("upload");
		if (this.refused.has(entry.id)) fail("refused");
		this.uploads.push(entry.id);
		const person = this.people.get(owner);
		if (!person.deleted.has(entry.id)) person.entries.set(entry.id, entry);
		return this.#answer();
	}

	async deleteEntry(owner, id) {
		this.#check(owner);
		this.people.get(owner).entries.delete(id);
		this.people.get(owner).deleted.add(id);
	}

	async notifyFriends() { this.notifications++; }

	#page(ids, after) { return [...ids].sort().filter((id) => !after || id > after).slice(0, this.pageSize); }

	async entries(owner, after) {
		this.#check(owner);
		await this.#at("download");
		const { entries } = this.people.get(owner);
		const answer = this.#page(entries.keys(), after).map((id) => ({ id, entry: this.unreadable.has(id) ? null : entries.get(id) }));
		await this.#at("entriesArrive");
		return answer;
	}

	async deletedEntries(owner, after) {
		this.#check(owner);
		return this.#page(this.people.get(owner).deleted, after);
	}

	async deleteAccount(owner) {
		this.#check(owner);
		this.user = null;
		try {
			await this.#at("deletionArrives");
			this.people.delete(owner);
			this.#answer();
		} catch (error) {
			this.user ??= owner;
			throw error;
		}
	}

	// Friends

	addPerson(name) {
		const id = crypto.randomUUID();
		this.people.set(id, { profile: { name, timeZone: "UTC", isSharingPaused: false }, entries: new Map(), deleted: new Set() });
		return id;
	}

	befriend(a, b) {
		for (const [one, other] of [[a, b], [b, a]]) this.levels.set(one, new Map([[other, "times"], ...this.levels.get(one) ?? []]));
	}

	async friends(owner) {
		this.#check(owner);
		if (this.readFailure) fail(this.readFailure);
		const answer = [...this.levels.get(owner) ?? []].map(([id, myLevel]) => {
			const { profile } = this.people.get(id);
			const isHidden = profile.isSharingPaused || this.levels.get(id).get(owner) === "off";
			return { id, name: profile.name, myLevel, sharing: isHidden ? { kind: "nothing" } : this.times.get(id) ?? { kind: "times", poops: [], last: null } };
		});
		await this.#at("friendsArrive");
		return answer.sort((a, b) => a.name < b.name ? -1 : 1);
	}

	async setLevel(owner, friend, level) {
		this.#check(owner);
		if (!this.levels.get(owner)?.has(friend)) fail("refused");
		this.levels.get(owner).set(friend, level);
		return this.#answer();
	}

	async removeFriend(owner, friend) {
		this.#check(owner);
		this.levels.get(owner)?.delete(friend);
		this.levels.get(friend)?.delete(owner);
		return this.#answer();
	}

	async block(owner, person) {
		this.#check(owner);
		this.blocks.set(owner, new Set([...this.blocks.get(owner) ?? [], person]));
		return this.removeFriend(owner, person);
	}
	async unblock(owner, person) {
		this.#check(owner);
		this.blocks.get(owner)?.delete(person);
	}
	async blockedPeople(owner) {
		this.#check(owner);
		if (this.readFailure) fail(this.readFailure);
		return [...this.blocks.get(owner) ?? []];
	}

	async report(owner, person, reason) {
		this.#check(owner);
		if (this.reports.length >= 10) fail("refused");
		this.reports.push(reason);
	}

	async createInvite(owner) {
		this.#check(owner);
		if ([...this.invites.values()].filter((inviter) => inviter === owner).length >= 10) fail("refused");
		const code = crypto.randomUUID().replaceAll("-", "");
		this.invites.set(code, owner);
		return code;
	}

	async acceptInvite(owner, code) {
		this.#check(owner);
		const inviter = this.invites.get(code);
		if (!inviter || inviter === owner || this.blocks.get(inviter)?.has(owner) || this.blocks.get(owner)?.has(inviter)) fail("refused");
		this.invites.delete(code);
		this.befriend(owner, inviter);
		return this.#answer();
	}
}

/** One browser, with its own log and settings. `restart` opens the app again there, in a tab that can have a lock. */
export async function browser(server, ...entries) {
	const factory = new IDBFactory();
	const storage = new MemoryStorage();
	const restart = async (syncLock) => {
		const store = await EntryStore.open(new Database(factory));
		const settings = new Settings(storage);
		const account = new Account(store, server, settings, undefined, syncLock);
		return { store, settings, account, friends: new Friends(account, server, settings), restart };
	};
	const app = await restart();
	for (const entry of entries) await app.store.save(entry);
	return app;
}

export const google = (name) => ({ kind: "google", idToken: name, nonce: "n", name });

/** Signs in, answers the name question if there is one, and waits for the first backup. */
export async function signIn({ account, friends }, name = "Alex") {
	await account.signIn(google(name));
	if (account.question?.kind === "name") await account.answerName(account.question.suggestion);
	await account.waitForSync();
	await friends.accountChanged();
	return account.owner;
}

export async function sync({ account }, downloading = false) {
	account.sync(downloading);
	await account.waitForSync();
}
