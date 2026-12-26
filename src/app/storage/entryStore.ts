// Your log, kept in this browser. Mirrors Storage/EntryStore.swift.
import { type LocalDay, parseDay } from "../model/localDay.ts";
import { type LogEntry, isSameEntry, newestFirst, parseEntry, parseID, toRow } from "../model/logEntry.ts";
import { Observable } from "../observable.ts";
import { Database, type Stores, answerOf } from "./database.ts";

/** A save or delete that has not been uploaded yet. */
export type PendingChange = { readonly id: string; readonly token: string } & (
	| { readonly kind: "save"; readonly entry: LogEntry }
	| { readonly kind: "delete" }
);

/** `token` is new on every change, so an upload cannot clear a change made after it started. */
interface PendingRow { id: string; token: string }

const markPending = ({ pending }: Stores, id: string) => { pending.put({ id, token: crypto.randomUUID() } satisfies PendingRow); };

function readable(row: unknown): LogEntry {
	const entry = parseEntry(row);
	if (!entry) throw new Error("A log in this browser cannot be read");
	return entry;
}

async function readChange({ entries }: Stores, { id, token }: PendingRow): Promise<PendingChange> {
	const row = await answerOf(entries.get(id));
	return row === undefined ? { id, token, kind: "delete" } : { id, token, kind: "save", entry: readable(row) };
}

export class EntryStore extends Observable {
	/** Newest first. */
	entries: readonly LogEntry[] = [];
	/** Changes that exist only in this browser. */
	waitingCount = 0;
	/**
	 * The account that holds the backup of this log. It stays after sign-out,
	 * so that nobody else's account can receive this log. Null if there has never been a backup.
	 */
	owner: string | null = null;
	/** The day you last tapped "Not yet". It is not a log, and it is never uploaded. */
	notYetDay: LocalDay | null = null;
	/** Runs after each change that needs an upload. */
	onLogChange: () => void = () => {};
	/** Runs after each change here, so that other tabs can read the log again. */
	onCommit: () => void = () => {};
	readonly #database: Database;
	#saves = 0;

	private constructor(database: Database) {
		super();
		this.#database = database;
	}

	static async open(database = new Database()): Promise<EntryStore> {
		const store = new EntryStore(database);
		await store.reload();
		return store;
	}

	/** True while a change is on its way to the disk. */
	get isSaving(): boolean { return this.#saves > 0; }

	/** Another tab can change the log too. */
	async reload(): Promise<void> {
		const [rows, waiting, owner, day] = await this.#database.run("readonly", ({ entries, pending, meta }) => Promise.all([
			answerOf(entries.getAll()), answerOf(pending.count()), answerOf(meta.get("owner")), answerOf(meta.get("notYetDay")),
		]));
		this.entries = rows.map(readable).sort(newestFirst);
		this.waitingCount = waiting;
		this.owner = parseID(owner);
		this.notYetDay = parseDay(day);
		this.changed();
	}

	/** Adds the entry, or replaces the one with the same ID. */
	async save(entry: LogEntry): Promise<void> {
		await this.#commit(async (stores) => {
			stores.entries.put(toRow(entry));
			markPending(stores, entry.id);
		});
		this.entries = [...this.entries.filter(({ id }) => id !== entry.id), entry].sort(newestFirst);
		this.changed();
		this.onLogChange();
	}

	async delete(id: string): Promise<void> {
		await this.#commit(async (stores) => {
			if (await answerOf(stores.entries.getKey(id)) === undefined) return;
			stores.entries.delete(id);
			markPending(stores, id);
		});
		this.entries = this.entries.filter((entry) => entry.id !== id);
		this.changed();
		this.onLogChange();
	}

	/** Deletes the log and forgets its owner. No deletion is sent to the backup. */
	async eraseLog(): Promise<void> {
		await this.#commit(async (stores) => {
			for (const store of Object.values(stores)) store.clear();
		});
		this.entries = [];
		this.owner = null;
		this.notYetDay = null;
		this.changed();
	}

	/** A failure only brings the question back after a restart, so it must not stop anything. */
	async setNotYet(day: LocalDay): Promise<void> {
		this.notYetDay = day;
		this.changed();
		await this.#commit(async ({ meta }) => { meta.put(day, "notYetDay"); }).catch(() => {});
	}

	/** At most one change per entry, in no particular order. */
	pendingChanges(): Promise<PendingChange[]> {
		return this.#database.run("readonly", async (stores) => {
			const waiting: PendingRow[] = await answerOf(stores.pending.getAll());
			return Promise.all(waiting.map((row) => readChange(stores, row)));
		});
	}

	/** Null if nothing waits for this entry. */
	pendingChange(id: string): Promise<PendingChange | null> {
		return this.#database.run("readonly", async (stores) => {
			const row: PendingRow | undefined = await answerOf(stores.pending.get(id));
			return row ? readChange(stores, row) : null;
		});
	}

	/** Does nothing if the entry changed again after `change` was read, so the newer change still uploads. */
	async markUploaded({ id, token }: PendingChange): Promise<void> {
		await this.#commit(async ({ pending }) => {
			const row: PendingRow | undefined = await answerOf(pending.get(id));
			if (row?.token === token) pending.delete(id);
		});
		this.changed();
	}

	/**
	 * Makes `newOwner` the only account that this log can be uploaded to, and marks the whole log for upload.
	 * Refuses if the log belongs to someone else. `eraseLog()` must come first.
	 */
	async link(newOwner: string): Promise<void> {
		await this.#commit(async (stores) => {
			const owner = await answerOf(stores.meta.get("owner"));
			if (owner === newOwner) return;
			if (owner !== undefined) throw new Error("The log belongs to another account");
			// Deletions from before the link are about entries that this account never had.
			stores.pending.clear();
			for (const id of await answerOf(stores.entries.getAllKeys())) markPending(stores, id as string);
			stores.meta.put(newOwner, "owner");
		});
		this.owner = newOwner;
		this.changed();
	}

	/** For an account that no longer exists. The log stays and can be linked to a new account. */
	async unlink(): Promise<void> {
		await this.#commit(async ({ meta }) => { meta.delete("owner"); });
		this.owner = null;
		this.changed();
	}

	/**
	 * Takes over what the backup of `owner` holds, without marking anything for upload.
	 * A change here that is still waiting for upload wins over the downloaded entry. So does one that another tab made and
	 * uploaded since `before`, which is the log from the start of the download.
	 * An entry that was deleted on another device goes away, even if it was edited here.
	 */
	async importBackup(owner: string, before: readonly LogEntry[], downloaded: readonly LogEntry[], deleted: ReadonlySet<string>): Promise<void> {
		const merged = await this.#commit(async (stores) => {
			// Another tab can sign out and erase the log during a download.
			if (await answerOf(stores.meta.get("owner")) !== owner) throw new Error("The log no longer belongs to this account");
			const waiting = new Set((await answerOf(stores.pending.getAllKeys())) as string[]);
			const all = new Map((await answerOf(stores.entries.getAll())).map(readable).map((entry) => [entry.id, entry]));
			const first = new Map(before.map((entry) => [entry.id, entry]));
			const isSame = (one?: LogEntry, other?: LogEntry) => one && other ? isSameEntry(one, other) : one === other;
			for (const entry of downloaded) {
				const old = all.get(entry.id);
				if (waiting.has(entry.id) || !isSame(old, first.get(entry.id)) || isSame(old, entry)) continue;
				stores.entries.put(toRow(entry));
				all.set(entry.id, entry);
			}
			for (const id of deleted) {
				if (all.delete(id)) stores.entries.delete(id);
				if (waiting.has(id)) stores.pending.delete(id);
			}
			return [...all.values()].sort(newestFirst);
		});
		this.entries = merged;
		this.changed();
	}

	async #commit<Value>(work: (stores: Stores) => Promise<Value>): Promise<Value> {
		this.#saves++;
		try {
			const [value, waiting] = await this.#database.run("readwrite", async (stores) => [await work(stores), await answerOf(stores.pending.count())] as const);
			this.waitingCount = waiting;
			this.onCommit();
			return value;
		} finally {
			this.#saves--;
		}
	}
}
