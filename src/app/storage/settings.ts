// A few small values that are not the log. They are in localStorage, and none of them is ever uploaded.
import { parseID } from "../model/logEntry.ts";

/** Without accounts, someone from 13 to 17 gets the same log. If the app needs an account, it is only for adults. */
export type AgeGroup = "teen" | "adult";
export type LoginKind = "apple" | "google" | "email";

const oneOf = <Value extends string>(values: readonly Value[], text: string | null) => values.find((value) => value === text) ?? null;

export class Settings {
	readonly #storage: Storage;

	constructor(storage: Storage) { this.#storage = storage; }

	#get(name: string): string | null { return this.#storage.getItem(`pooppal.${name}`); }
	#set(name: string, value: string | null): void {
		if (value === null) this.#storage.removeItem(`pooppal.${name}`);
		else this.#storage.setItem(`pooppal.${name}`, value);
	}

	get ageGroup(): AgeGroup | null { return oneOf(["teen", "adult"], this.#get("ageGroup")); }
	set ageGroup(group: AgeGroup | null) { this.#set("ageGroup", group); }

	/** The kind of the last finished sign-in in this browser. Another kind can lead to a second, empty account. */
	get lastLogin(): LoginKind | null { return oneOf(["apple", "google", "email"], this.#get("lastLogin")); }
	set lastLogin(kind: LoginKind | null) { this.#set("lastLogin", kind); }

	/**
	 * True from the start of a sign-in until it finished or was dropped. The tab can close in between.
	 * The login that is left then must not be used, even if it belongs to the owner of the log:
	 * a code for a forgotten password signs you in before the new password is saved.
	 */
	get hasUnfinishedSignIn(): boolean { return this.#get("hasUnfinishedSignIn") === "true"; }
	set hasUnfinishedSignIn(value: boolean) { this.#set("hasUnfinishedSignIn", value ? "true" : null); }

	/**
	 * The account that the person asked to delete, until the server shows that it still exists.
	 * The tab can close before the answer comes, and the login of a deleted account ends after a while.
	 * Then nothing can prove the deletion, and the log must not stay locked to an account that is gone.
	 */
	get deletionAsked(): string | null { return parseID(this.#get("deletionAsked")); }
	set deletionAsked(owner: string | null) { this.#set("deletionAsked", owner); }

	/** True after the note that the log is only in this browser. */
	get knowsWhereLogIs(): boolean { return this.#get("knowsWhereLogIs") === "true"; }
	set knowsWhereLogIs(value: boolean) { this.#set("knowsWhereLogIs", value ? "true" : null); }

	/** The names of people you blocked, because the server returns only their IDs. It holds one account at a time. */
	blockedNames(owner: string): Record<string, string> {
		try {
			const saved = JSON.parse(this.#get("blockedNames") ?? "null");
			if (saved?.owner !== owner) return {};
			return Object.fromEntries(Object.entries(saved.names).filter((pair): pair is [string, string] => typeof pair[1] === "string"));
		} catch {
			return {};
		}
	}

	/** A failure costs only a name in a list, so it must not stop a block. */
	setBlockedNames(owner: string | null, names: Record<string, string>): void {
		try {
			this.#set("blockedNames", owner && Object.keys(names).length ? JSON.stringify({ owner, names }) : null);
		} catch { /* full */ }
	}
}
