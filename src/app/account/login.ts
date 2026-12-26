// The login in this browser. It is known at once, and the code that talks to the server comes later, so the log never waits for it.
import { parseID } from "../model/logEntry.ts";
import { type Server, ServerError } from "./server.ts";

export const loginKey = "pooppal.login";

/** Null if there is none, or if it is damaged. */
export function savedLogin(storage: Storage): { readonly user?: { readonly id?: unknown }; readonly access_token?: string } | null {
	try {
		return JSON.parse(storage.getItem(loginKey) ?? "null");
	} catch {
		return null;
	}
}

export const signedInUser = (storage: Storage): string | null => parseID(savedLogin(storage)?.user?.id);

export interface RealServer extends Server {
	/** Tells the server to end this login. The browser has forgotten it already. */
	endLogin(token: string): Promise<void>;
}

/** Downloads the code for the server only when a call needs it. If that fails or takes too long, there is no connection, and the next call tries again. */
export function laterServer(storage: Storage, load: () => Promise<RealServer>): Server {
	let loading: Promise<RealServer> | null = null;
	const real = () => new Promise<RealServer>((resolve, reject) => {
		const giveUp = () => reject(new ServerError("noConnection"));
		const timer = setTimeout(giveUp, 30_000);
		(loading ??= load()).then(resolve, () => { loading = null; giveUp(); }).finally(() => clearTimeout(timer));
	});
	const now: Pick<Server, "signedInUser" | "signOut"> = {
		signedInUser: () => signedInUser(storage),
		async signOut() {
			const token = savedLogin(storage)?.access_token;
			storage.removeItem(loginKey);
			if (token) await real().then((server) => server.endLogin(token)).catch(() => {});
		},
	};
	return new Proxy(now as Server, {
		get: (now, name: keyof Server) => now[name] ?? (async (...values: unknown[]) => {
			const server = await real();
			return (server[name] as (...values: unknown[]) => unknown)(...values);
		}),
	});
}
