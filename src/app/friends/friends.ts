// Your friends, and what you share with each of them. All of it stays in memory. Mirrors Friends/Friends.swift.
//
// An answer can get lost after the server finished a change. So after a failure, this asks the server again.
// If that fails too, it assumes that friends can see more, never less.
import type { Account } from "../account/account.ts";
import { type Problem, type Server, ServerError, problemOf } from "../account/server.ts";
import { Observable } from "../observable.ts";
import type { Settings } from "../storage/settings.ts";
import { type Friend, type ShareLevel, shareLevels } from "./friend.ts";

export interface BlockedPerson {
	readonly id: string;
	/** Null if you blocked them on another device. */
	readonly name: string | null;
}

export class Friends extends Observable {
	readonly account: Account;
	/** Why the last refresh failed. Null if it worked. */
	refreshProblem: Problem | null = null;
	/** Levels that the server has not confirmed yet, by friend. */
	readonly levelChanges = new Map<string, ShareLevel>();

	readonly #server: Server;
	readonly #settings: Settings;
	/** In memory until the server confirms the block, so a failed one leaves no name in this browser. */
	#blocking: Record<string, string> = {};
	#loaded: { readonly owner: string; readonly friends: readonly Friend[]; readonly at: number } | null = null;
	/** Goes up with every refresh and change, so an older answer cannot replace a newer one. */
	#latestCall = 0;
	#accepting: { readonly code: string; readonly before: ReadonlySet<string> } | null = null;

	constructor(account: Account, server: Server, settings: Settings) {
		super();
		this.account = account;
		this.#server = server;
		this.#settings = settings;
	}

	/** Checks the owner on every read, so nobody sees the friends of the person before them. */
	get #current() { return this.#loaded && this.#loaded.owner === this.account.owner ? this.#loaded : null; }
	/** Null until the first answer for this account. */
	get list(): readonly Friend[] | null { return this.#current?.friends ?? null; }
	get loadedAt(): number | null { return this.#current?.at ?? null; }
	friend(id: string): Friend | null { return this.list?.find((friend) => friend.id === id) ?? null; }

	/** Call this at the start, and each time someone signs in or out. */
	async accountChanged(): Promise<void> {
		if (!this.account.owner) {
			this.#loaded = null;
			this.#accepting = null;
			this.#blocking = {};
			this.refreshProblem = null;
			this.changed();
		}
		// The log keeps its owner after a sign-out, and so do the names.
		const { owner } = this.account.store;
		this.#settings.setBlockedNames(owner, owner ? this.#settings.blockedNames(owner) : {});
		await this.refresh();
	}

	async refresh(): Promise<void> { await this.#load().catch(() => {}); }

	#owner(): string {
		const { owner } = this.account;
		if (!owner) throw new ServerError("signedOut");
		return owner;
	}

	async #load(): Promise<readonly Friend[]> {
		const owner = this.#owner();
		const call = ++this.#latestCall;
		try {
			const friends = await this.#server.friends(owner);
			if (call === this.#latestCall && owner === this.account.owner) {
				this.#loaded = { owner, friends, at: Date.now() };
				this.refreshProblem = null;
				this.changed();
			}
			return friends;
		} catch (error) {
			const problem = problemOf(error) ?? "unavailable";
			if (call === this.#latestCall && owner === this.account.owner) {
				this.refreshProblem = problem;
				this.changed();
			}
			// Lets the account find out whether the login ended.
			if (problem === "signedOut") this.account.sync();
			throw error;
		}
	}

	/** Shows the new level only after the server confirmed it. */
	async setLevel(friend: Friend, level: ShareLevel): Promise<void> {
		if (this.levelChanges.has(friend.id)) return;
		this.levelChanges.set(friend.id, level);
		this.changed();
		const show = (myLevel: ShareLevel) => this.#update((friends) => friends.map((other) => other.id === friend.id ? { ...other, myLevel } : other));
		try {
			await this.#change((owner) => this.#server.setLevel(owner, friend.id, level));
			show(level);
		} catch (error) {
			const friends = await this.#load().catch(() => null);
			if (!friends) {
				show(shareLevels[Math.max(shareLevels.indexOf(friend.myLevel), shareLevels.indexOf(level))]);
				throw error;
			}
			if (friends.find(({ id }) => id === friend.id)?.myLevel !== level) throw error;
		} finally {
			this.levelChanges.delete(friend.id);
			this.changed();
		}
	}

	async remove(friend: Friend): Promise<void> {
		try {
			await this.#change((owner) => this.#server.removeFriend(owner, friend.id));
			this.#leave(friend);
		} catch (error) {
			const friends = await this.#load().catch(() => null);
			if (!friends || friends.some(({ id }) => id === friend.id)) throw error;
		}
	}

	async block(friend: Friend): Promise<void> {
		const owner = this.#owner();
		this.#blocking[friend.id] = friend.name;
		try {
			await this.#change((owner) => this.#server.block(owner, friend.id));
			this.#settings.setBlockedNames(owner, { ...this.#settings.blockedNames(owner), [friend.id]: friend.name });
		} catch (error) {
			// A missing friend is not enough proof here, because they could have removed you.
			const blocked = await this.blockedPeople().catch(() => []);
			if (!blocked.some(({ id }) => id === friend.id)) throw error;
		}
		this.#leave(friend);
	}

	report(friend: Friend, reason: string): Promise<void> { return this.#server.report(this.#owner(), friend.id, reason); }

	async blockedPeople(): Promise<BlockedPerson[]> {
		const owner = this.#owner();
		const blocked = await this.#server.blockedPeople(owner);
		const names = { ...this.#settings.blockedNames(owner), ...this.#blocking };
		const known = Object.fromEntries(Object.entries(names).filter(([id]) => blocked.includes(id)));
		if (owner === this.account.owner) this.#settings.setBlockedNames(owner, known);
		const order = ({ id, name }: BlockedPerson) => `${name ?? "\u{10FFFF}"}\n${id}`;
		return blocked.map((id) => ({ id, name: known[id] ?? null })).sort((a, b) => order(a) < order(b) ? -1 : 1);
	}

	async unblock(person: BlockedPerson): Promise<void> { await this.#server.unblock(this.#owner(), person.id); }

	/** Drops the answer of any refresh that overlaps with the change. */
	async #change(call: (owner: string) => Promise<void>): Promise<void> {
		const owner = this.#owner();
		this.#latestCall++;
		try {
			await call(owner);
		} finally {
			this.#latestCall++;
		}
		if (owner !== this.account.owner) throw new ServerError("signedOut");
	}

	#update(edit: (friends: readonly Friend[]) => readonly Friend[]): void {
		const current = this.#current;
		if (current) this.#loaded = { ...current, friends: edit(current.friends) };
		this.changed();
	}

	#leave(friend: Friend): void { this.#update((friends) => friends.filter(({ id }) => id !== friend.id)); }

	createInvite(): Promise<string> { return this.#server.createInvite(this.#owner()); }

	/** Call this only after the person agreed. Returns the new friend, or null if you were friends already. */
	async accept(code: string): Promise<Friend | null> {
		const owner = this.#owner();
		if (this.#accepting?.code !== code) this.#accepting = { code, before: new Set((await this.#load()).map(({ id }) => id)) };
		const { before } = this.#accepting;
		const added = async () => (await this.#load().catch(() => [])).find(({ id }) => !before.has(id)) ?? null;
		try {
			await this.#server.acceptInvite(owner, code);
		} catch (error) {
			// The server accepts a code once. If the answer got lost, a second try fails, but the friend is there.
			const friend = await added();
			if (!friend) throw error;
			this.#accepting = null;
			return friend;
		}
		this.#accepting = null;
		return added();
	}
}
