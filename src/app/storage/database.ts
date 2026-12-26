// The log in this browser (IndexedDB). It works offline, and nothing leaves the browser from here.

const name = "pooppal";
const stores = ["entries", "pending", "meta"] as const;
export type Stores = Record<(typeof stores)[number], IDBObjectStore>;

export const answerOf = <Value>(request: IDBRequest<Value>): Promise<Value> => new Promise((resolve, reject) => {
	request.onsuccess = () => resolve(request.result);
	request.onerror = () => reject(request.error);
});

export class Database {
	#connection: Promise<IDBDatabase> | null = null;
	readonly #factory: IDBFactory;

	constructor(factory: IDBFactory = indexedDB) { this.#factory = factory; }

	#open(): Promise<IDBDatabase> {
		return this.#connection ??= new Promise<IDBDatabase>((resolve, reject) => {
			const request = this.#factory.open(name, 1);
			request.onupgradeneeded = () => {
				for (const store of ["entries", "pending"]) request.result.createObjectStore(store, { keyPath: "id" });
				request.result.createObjectStore("meta");
			};
			request.onsuccess = () => {
				const database = request.result;
				// Without this, an old tab would stop a new version from opening.
				database.onversionchange = () => { database.close(); this.#connection = null; };
				database.onclose = () => { this.#connection = null; };
				resolve(database);
			};
			request.onerror = () => reject(request.error);
		}).catch((error) => {
			this.#connection = null;
			throw error;
		});
	}

	/** All of `work` is saved, or nothing. It may wait only for requests of these stores. */
	async run<Value>(mode: "readonly" | "readwrite", work: (stores: Stores) => Promise<Value>): Promise<Value> {
		const transaction = await this.#transaction(mode);
		const ended = new Promise<void>((resolve, reject) => {
			transaction.oncomplete = () => resolve();
			transaction.onabort = () => reject(transaction.error ?? new Error("The change was not saved"));
		});
		ended.catch(() => {}); // `work` can fail first
		let value: Value;
		try {
			value = await work(Object.fromEntries(stores.map((store) => [store, transaction.objectStore(store)])) as Stores);
		} catch (error) {
			try { transaction.abort(); } catch { /* it ended already */ }
			throw error;
		}
		await ended;
		return value;
	}

	async #transaction(mode: "readonly" | "readwrite"): Promise<IDBTransaction> {
		// "strict" waits until the disk has it, so a log that shows as saved is saved.
		const options = { durability: "strict" } as const;
		try {
			return (await this.#open()).transaction(stores, mode, options);
		} catch {
			// Safari can end the connection while the page is in the background.
			this.#connection = null;
			return (await this.#open()).transaction(stores, mode, options);
		}
	}
}
