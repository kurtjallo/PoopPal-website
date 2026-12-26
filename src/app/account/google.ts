// One sign-in with Google, without Google's script and without a secret. Google sends a signed token back in the part of
// the address after "#", which browsers do not send to a server. Mirrors what Account/GoogleSignIn.swift does with a code.

/** What this tab must remember while Google's page is open. */
interface Trip {
	/** Google sends it back, so an answer to another sign-in is noticed. */
	readonly state: string;
	/** Google gets only its hash. The server gets the value and compares, so a stolen answer cannot be used again. */
	readonly nonce: string;
	/** An invite that waits for the sign-in. */
	readonly invite: string | null;
}

export type GoogleAnswer =
	| { readonly kind: "login"; readonly idToken: string; readonly nonce: string; readonly name: string; readonly invite: string | null }
	/** The person said no on Google's page. Nothing went wrong. */
	| { readonly kind: "cancelled"; readonly invite: string | null }
	| { readonly kind: "failed"; readonly invite: string | null };

const key = "pooppal.google";
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));

/** Returns the address of Google's page. `storage` belongs to this tab only. */
export async function startGoogle(clientID: string, appAddress: string, invite: string | null, storage: Storage): Promise<string> {
	const trip: Trip = { state: random(), nonce: random(), invite };
	storage.setItem(key, JSON.stringify(trip));
	const page = new URL("https://accounts.google.com/o/oauth2/v2/auth");
	page.search = new URLSearchParams({
		client_id: clientID,
		redirect_uri: appAddress,
		response_type: "id_token",
		scope: "openid email profile",
		state: trip.state,
		nonce: hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(trip.nonce)))),
		// Without this, Google can pick an account without asking.
		prompt: "select_account",
	}).toString();
	return page.href;
}

/** Null if `fragment` is not from Google. The caller must first remove it from the address. */
export function finishGoogle(fragment: string, storage: Storage): GoogleAnswer | null {
	const answer = new URLSearchParams(fragment);
	if (!answer.has("state") || !(answer.has("id_token") || answer.has("error"))) return null;
	const trip = readTrip(storage);
	storage.removeItem(key);
	const invite = trip?.invite ?? null;
	const idToken = answer.get("id_token");
	if (!trip || answer.get("state") !== trip.state) return { kind: "failed", invite };
	if (answer.get("error") === "access_denied") return { kind: "cancelled", invite };
	return idToken ? { kind: "login", idToken, nonce: trip.nonce, name: nameIn(idToken), invite } : { kind: "failed", invite };
}

function readTrip(storage: Storage): Trip | null {
	try {
		return JSON.parse(storage.getItem(key) ?? "null");
	} catch {
		return null;
	}
}

/** Only a suggestion for the name question. Supabase checks the signature of the token. */
function nameIn(idToken: string): string {
	try {
		const text = atob(idToken.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"));
		const { name } = JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (char) => char.charCodeAt(0))));
		return typeof name === "string" ? name : "";
	} catch {
		return "";
	}
}
