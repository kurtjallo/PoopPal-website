// Starts the web app.
import { render } from "preact";
import { Account, type SignInLock } from "./account/account.ts";
import { finishGoogle } from "./account/google.ts";
import { laterServer } from "./account/login.ts";
import { oneTabAtATime } from "./account/syncLock.ts";
import { readConfig } from "./config.ts";
import { Friends } from "./friends/friends.ts";
import { openInvite } from "./friends/invite.ts";
import { workOffline } from "./offline.ts";
import { Root } from "./root.tsx";
import { StorageError } from "./screens/storageError.tsx";
import { EntryStore } from "./storage/entryStore.ts";
import { Settings } from "./storage/settings.ts";

/**
 * The address can hold a login from Google or the code of an invite. Both must be gone from it before anything else
 * runs, so that they are not in a bookmark, in a copied address, or on a picture of the screen.
 * The history of the browser can still keep the address that opened this page, and no page can change that. So the invite
 * page hands over the code in the storage of the tab. Google can answer only in the address.
 */
function takeSecrets() {
	const fragment = location.hash.slice(1);
	const code = fragment.match(/^\/invite\/?(.*)$/)?.[1] ?? sessionStorage.getItem("pooppal.invite") ?? undefined;
	sessionStorage.removeItem("pooppal.invite");
	const isAnswer = /(^|&)(id_token|error|state)=/.test(fragment);
	if (code !== undefined || isAnswer) history.replaceState(null, "", location.pathname);
	const google = isAnswer ? finishGoogle(fragment, sessionStorage) : null;
	const invite = code ?? google?.invite;
	return { google, invite: invite == null ? null : openInvite(invite) };
}

const lockName = "pooppal-sign-in";
const lock: SignInLock = {
	hold() {
		this.release();
		// The newest sign-in counts.
		void navigator.locks?.request(lockName, { steal: true }, () => new Promise<void>((done) => { this.release = done; })).catch(() => {});
	},
	release() {},
	isHeld: async () => (await navigator.locks?.query())?.held?.some(({ name }) => name === lockName) ?? false,
};

const place = document.getElementById("app")!;
const config = readConfig(place);
const secrets = takeSecrets();

const loadServerCode = () => import("./account/supabase.ts");
const connect = ({ url, key }: { url: string; key: string }) => laterServer(localStorage, async () => new (await loadServerCode()).SupabaseServer(url, key, localStorage));

let isBusy = () => false;

async function start(): Promise<void> {
	try {
		const settings = new Settings(localStorage);
		const store = await EntryStore.open();
		const server = config.server && connect(config.server);
		const account = server && new Account(store, server, settings, lock, oneTabAtATime(navigator.locks, new BroadcastChannel("pooppal-sync")));
		// The code of an invite is in memory, and waits for the answer about the age.
		isBusy = () => store.isSaving || account?.isBusy === true || !settings.ageGroup;
		const friends = server && account && new Friends(account, server, settings);

		// The person can have the app open in two tabs. Both show the same log and the same account.
		const tabs = new BroadcastChannel("pooppal");
		tabs.onmessage = ({ data }) => { if (data === "log") void store.reload(); else location.reload(); };
		store.onCommit = () => tabs.postMessage("log");
		const announce = () => tabs.postMessage("account");
		if (account) account.onOwnerChange = announce;

		render(<Root config={config} store={store} settings={settings} account={account} friends={friends} announce={announce} {...secrets} />, place);
		// The log never waits for this. Without accounts, nobody downloads it.
		if (server) loadServerCode().catch(() => { /* the first call tries again */ });
	} catch {
		render(<StorageError retry={start} />, place);
	}
}

// After Back from Google's page, a browser can show this page exactly as it was, still waiting.
addEventListener("pageshow", ({ persisted }) => { if (persisted) location.reload(); });
void start();
workOffline(place.dataset.build, () => isBusy());
