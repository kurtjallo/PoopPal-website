// Only one tab of this browser talks to the backup at a time. Two at once could send an old log after a newer edit of it.
// On an iPhone there is only one app, and Account.swift needs only `guard syncTask == nil`.

/**
 * Waits for its turn, and ends when `work` ends. Returns false if another tab took over, and then `stop` is aborted.
 * If `stop` is aborted while it waits, `work` never starts.
 */
export type SyncLock = (stop: AbortController, work: (isAlive: () => void) => Promise<void>) => Promise<boolean>;

export const noSyncLock: SyncLock = async (_, work) => {
	await work(() => {});
	return true;
};

/**
 * A phone can put a tab to sleep in the middle of a backup, and the tab then keeps its turn. So the tab that works says so after
 * each answer of the server, and one that waits takes over after `patience` seconds without a word. One answer takes at most 30.
 * The seconds are counted one by one, because a tab that slept itself must listen again first.
 * `locks` is undefined in browsers from before 2022. They cannot show the dialogs of the app either.
 */
export function oneTabAtATime(locks: LockManager | null | undefined, channel: BroadcastChannel, { name = "pooppal-sync", patience = 90, tick = 1000 } = {}): SyncLock {
	if (!locks) return noSyncLock;
	return async (stop, work) => {
		const waiting = new AbortController();
		const leave = () => waiting.abort();
		let silence = 0;
		const hear = () => { silence = 0; };
		const clock = setInterval(() => { if (++silence >= patience) leave(); }, tick);
		channel.addEventListener("message", hear);
		stop.signal.addEventListener("abort", leave);
		const endWait = () => {
			clearInterval(clock);
			channel.removeEventListener("message", hear);
			stop.signal.removeEventListener("abort", leave);
		};
		let running = null as Promise<void> | null;
		const start = () => {
			endWait();
			const isAlive = () => channel.postMessage("alive");
			isAlive();
			return running = work(isAlive);
		};
		for (const options of [{ signal: waiting.signal }, { steal: true }]) {
			try {
				await locks.request(name, options, start);
				return true;
			} catch {
				if (running) {
					// Another tab took over. A request of this one can still be on its way, so its answer must change nothing.
					stop.abort();
					await running;
					return false;
				}
				if (stop.signal.aborted) {
					endWait();
					return true;
				}
			}
		}
		// This browser refuses locks, for example because it blocks the storage of websites.
		await start();
		return true;
	};
}
