// Moves changes between this browser and the backup of one account. Mirrors Account/LogSync.swift.
// The tab can close at any point. Whatever was not confirmed waits here and is sent again.
import { HOUR } from "../model/localDay.ts";
import type { LogEntry } from "../model/logEntry.ts";
import type { EntryStore, PendingChange } from "../storage/entryStore.ts";
import { type Server, problemOf } from "./server.ts";

export class Stopped extends Error {}

export interface Sync {
	readonly owner: string;
	readonly store: EntryStore;
	readonly server: Server;
	/** Call this after each answer. It throws `Stopped` if this sync must end, and tells the other tabs that this one still works. */
	readonly goOn: () => void;
}

/** Returns how many changes the server refused. They keep waiting, and they do not stop the others. */
export async function upload({ owner, store, server, goOn }: Sync): Promise<number> {
	const refused = new Set<string>();
	for (;;) {
		// Read again after each round, because you can log or edit while an upload runs.
		const waiting = (await store.pendingChanges()).filter(({ token }) => !refused.has(token));
		if (waiting.length === 0) return refused.size;
		for (const { id } of waiting) {
			goOn();
			// Another tab can have changed or sent it in the meantime.
			const change = await store.pendingChange(id);
			if (!change || refused.has(change.token)) continue;
			try {
				await send(change);
			} catch (error) {
				if (problemOf(error) !== "refused") throw error;
				refused.add(change.token);
			}
		}
	}

	async function send(change: PendingChange) {
		if (change.kind === "delete") {
			await server.deleteEntry(owner, change.id);
			return store.markUploaded(change);
		}
		await server.upload(owner, change.entry);
		await store.markUploaded(change);
		goOn();
		// The server tells friends about poops from the last hour only.
		if (change.entry.poop && change.entry.occurredAt > Date.now() - HOUR) await server.notifyFriends();
	}
}

/** Returns false if the backup has logs that this version of the app cannot read. */
export async function download({ owner, store, server, goOn }: Sync): Promise<boolean> {
	// If a log changes here after this moment, the answers below can be older than that change, even if it is uploaded by then.
	await store.reload();
	const before = store.entries;
	const entries: LogEntry[] = [];
	const unreadable: string[] = [];
	for (let last: string | null = null; ;) {
		const page = await server.entries(owner, last);
		if (page.length === 0) break;
		for (const { id, entry } of page) {
			if (entry) entries.push(entry);
			else unreadable.push(id);
		}
		last = page.at(-1)!.id;
		goOn();
	}
	// Read after the entries, so an entry that another device deletes in between still goes away.
	const deleted = new Set<string>();
	for (let last: string | null = null; ;) {
		const page = await server.deletedEntries(owner, last);
		if (page.length === 0) break;
		for (const id of page) deleted.add(id);
		last = page.at(-1)!;
		goOn();
	}
	goOn();
	await store.importBackup(owner, before, entries, deleted);
	goOn();
	return unreadable.every((id) => deleted.has(id));
}
