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
	readonly signal: AbortSignal;
}

export const checkStopped = (signal: AbortSignal) => { if (signal.aborted) throw new Stopped(); };

/** Returns how many changes the server refused. They keep waiting, and they do not stop the others. */
export async function upload({ owner, store, server, signal }: Sync): Promise<number> {
	const refused = new Set<string>();
	for (;;) {
		// Read again after each round, because you can log or edit while an upload runs.
		const waiting = (await store.pendingChanges()).filter(({ token }) => !refused.has(token));
		if (waiting.length === 0) return refused.size;
		for (const change of waiting) {
			checkStopped(signal);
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
		checkStopped(signal);
		// The server tells friends about poops from the last hour only.
		if (change.entry.poop && change.entry.occurredAt > Date.now() - HOUR) await server.notifyFriends();
	}
}

/** Returns false if the backup has logs that this version of the app cannot read. */
export async function download({ owner, store, server, signal }: Sync): Promise<boolean> {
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
	}
	// Read after the entries, so an entry that another device deletes in between still goes away.
	const deleted = new Set<string>();
	for (let last: string | null = null; ;) {
		const page = await server.deletedEntries(owner, last);
		if (page.length === 0) break;
		for (const id of page) deleted.add(id);
		last = page.at(-1)!;
	}
	checkStopped(signal);
	await store.importBackup(owner, entries, deleted);
	checkStopped(signal);
	return unreadable.every((id) => deleted.has(id));
}
