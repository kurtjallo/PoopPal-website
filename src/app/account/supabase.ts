// The real server. Mirrors Account/SupabaseServer.swift and Friends/FriendServer.swift.
import { type AuthError, type SupabaseClient, createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { type Friend, type ShareLevel, parseFriend } from "../friends/friend.ts";
import { type LogEntry, parseEntry, toRow } from "../model/logEntry.ts";
import type { LoginKind } from "../storage/settings.ts";
import { type RealServer, loginKey, savedLogin, signedInUser } from "./login.ts";
import { type CodePurpose, type DownloadedEntry, type Login, type Problem, type Profile, ServerError } from "./server.ts";

/** The server allows 1,000 rows for each request. */
const pageSize = 1000;
const entryColumns = "id,owner_id,kind,occurred_at,local_day,shape,size,color,color_cause,symptoms,on_period";
/** Only these answers end a login, as in the library of the iPhone app. Every other one can be different a minute later. */
const endOfLogin = ["refresh_token_not_found", "refresh_token_already_used", "session_not_found", "session_expired", "user_banned"];

type Client = SupabaseClient;
type Row = Record<string, unknown>;
type Call = (client: Client) => PromiseLike<DatabaseAnswer> & { setHeader(name: string, value: string): PromiseLike<DatabaseAnswer> };
interface DatabaseAnswer { data: unknown; error: { code: string; message: string } | null; status: number }

function loginProblem(error: AuthError): Problem {
	if (isAuthRetryableFetchError(error)) return error.status ? "unavailable" : "noConnection";
	switch (error.code) {
		case "invalid_credentials": return "wrongEmailOrPassword";
		case "email_not_confirmed": return "emailNotConfirmed";
		case "validation_failed":
		case "email_address_invalid": return "badEmail";
		case "otp_expired": return "wrongCode";
		case "weak_password": return "weakPassword";
		case "captcha_failed": return "robotCheckFailed";
		case "over_email_send_rate_limit":
		case "over_request_rate_limit": return "tooManyTries";
		default: return error.name === "AuthSessionMissingError" ? "signedOut" : "unavailable";
	}
}

function databaseProblem({ code, message }: { code: string; message: string }, status: number): Problem {
	if (status === 0) return "noConnection";
	if (message.includes("display_name_is_polite")) return "nameNotAllowed";
	// Postgres error classes 22 and 23 are about the data itself.
	if (/^2[23]/.test(code)) return "refused";
	if (message === "profile_required") return "signedOut";
	// The database functions say no with this code, for example for an invite that does not work.
	return code === "P0001" ? "refused" : "unavailable";
}

function check(error: AuthError | null): void {
	if (error) throw new ServerError(loginProblem(error));
}

export class SupabaseServer implements RealServer {
	readonly #client: Client;
	readonly #storage: Storage;
	/** Not before this time, because the login service had too many requests. */
	#nextRenewal = 0;

	constructor(url: string, key: string, storage: Storage) {
		this.#storage = storage;
		this.#client = createClient(url, key, {
			auth: {
				storage, storageKey: loginKey, flowType: "implicit",
				// Google's answer in the address is for our own code. See google.ts.
				detectSessionInUrl: false,
			},
			// The backup has its own way to try again.
			db: { retry: false },
			global: { fetch: (input, init) => this.#fetch(String(input), { ...init, cache: "no-store", signal: init?.signal ?? AbortSignal.timeout(30_000) }) },
		});
	}

	async #fetch(address: string, init: RequestInit): Promise<Response> {
		const isRenewal = address.includes("/auth/v1/token?grant_type=refresh_token");
		// The library deletes the login after every refusal, but it keeps it after this status, and tries again later.
		const later = () => new Response(null, { status: 503 });
		if (isRenewal && Date.now() < this.#nextRenewal) return later();
		const answer = await fetch(address, init);
		if (!/\/auth\/v1\/(token|verify)\b/.test(address)) return answer;
		const body = await answer.clone().json().catch(() => null);
		if (answer.ok) {
			// The end of the login is a time on the clock of the server. Without it, the library counts from now on the clock of this
			// device, which can be wrong. It would renew the login for every call, or never.
			return body?.expires_in ? Response.json({ ...body, expires_at: undefined }) : answer;
		}
		if (isRenewal && answer.status === 429) this.#nextRenewal = Date.now() + 60_000;
		return !isRenewal || endOfLogin.some((code) => code === body?.error_code || code === body?.code) ? answer : later();
	}

	signedInUser(): string | null { return signedInUser(this.#storage); }

	async signIn(login: Login): Promise<string> {
		const { auth } = this.#client;
		if (login.kind === "google") {
			const { data, error } = await auth.signInWithIdToken({ provider: "google", token: login.idToken, nonce: login.nonce });
			check(error);
			return data.user!.id;
		}
		if ("password" in login) {
			const { email, password, robotToken } = login;
			const { data, error } = await auth.signInWithPassword({ email, password, options: { captchaToken: robotToken } });
			check(error);
			return data.user!.id;
		}
		const { data, error } = await auth.verifyOtp({ email: login.email, token: login.code, type: login.purpose === "newAccount" ? "signup" : "recovery" });
		check(error);
		// Also for a new account: with the code, the server forgets the password of whoever signed up with this email.
		const { error: notSaved } = await auth.updateUser({ password: login.newPassword });
		if (notSaved?.code === "weak_password") throw new ServerError("weakPassword");
		if (notSaved && notSaved.code !== "same_password") throw new ServerError("passwordNotSaved");
		return data.user!.id;
	}

	async signUp(email: string, password: string, robotToken?: string): Promise<void> {
		const { data, error } = await this.#client.auth.signUp({ email, password, options: { captchaToken: robotToken } });
		// Our settings hide this. If they ever do not, the app still does.
		if (error?.code === "user_already_exists") return;
		check(error);
		// Only a server with wrong settings lets people in without a code.
		if (data.session) {
			await this.signOut();
			throw new ServerError("unavailable");
		}
	}

	async sendCode(email: string, purpose: CodePurpose, robotToken?: string): Promise<void> {
		const { auth } = this.#client;
		const options = { captchaToken: robotToken };
		const { error } = purpose === "newAccount"
			? await auth.resend({ email, type: "signup", options })
			: await auth.resetPasswordForEmail(email, options);
		// The server says this only about an email with an account.
		if (error?.code !== "over_email_send_rate_limit") check(error);
	}

	async signOut(): Promise<void> {
		const token = savedLogin(this.#storage)?.access_token;
		// The library would first renew an expired login, and it could wait half a minute for that.
		this.#storage.removeItem(loginKey);
		if (token) await this.endLogin(token);
	}

	async endLogin(token: string): Promise<void> { await this.#client.auth.admin.signOut(token, "local").catch(() => {}); }

	async loginKinds(): Promise<LoginKind[]> {
		// The saved login can miss a kind that joined the account with that same login.
		const { data } = await this.#client.auth.getUserIdentities().catch(() => ({ data: null }));
		return (data?.identities ?? []).map(({ provider }) => provider).filter((kind) => kind === "apple" || kind === "google" || kind === "email");
	}

	/**
	 * Renews an expired login first, and returns what goes with the request. The client would read the login again,
	 * and another tab can sign someone else in between. `isExpired` renews it even if the clock of this device says that it is good.
	 */
	async #signedIn(owner: string, isExpired = false): Promise<string> {
		const { auth } = this.#client;
		const { data, error } = await (isExpired ? auth.refreshSession() : auth.getSession());
		// A login that the server refused to renew is already gone from this browser.
		if (error && isAuthRetryableFetchError(error)) check(error);
		if (data.session?.user.id !== owner) throw new ServerError("signedOut");
		return `Bearer ${data.session.access_token}`;
	}

	async #ask(owner: string, call: Call): Promise<unknown> {
		const ask = async (login: string) => call(this.#client).setHeader("Authorization", login);
		let answer = await ask(await this.#signedIn(owner));
		if (answer.status === 401 && /^PGRST30[13]$/.test(answer.error?.code ?? "")) answer = await ask(await this.#signedIn(owner, true));
		const { data, error, status } = answer;
		if (error) throw new ServerError(databaseProblem(error, status));
		return data;
	}

	/** A `select` always answers with a list. */
	async #rows(owner: string, call: Call): Promise<Row[]> {
		const data = await this.#ask(owner, call);
		if (!Array.isArray(data)) throw new ServerError("unavailable");
		return data;
	}

	async profile(owner: string): Promise<Profile | null> {
		const [row] = await this.#rows(owner, (client) => client.from("profiles").select("display_name,time_zone,sharing_paused").eq("id", owner));
		return row ? { name: String(row.display_name), timeZone: String(row.time_zone), isSharingPaused: row.sharing_paused === true } : null;
	}

	async saveProfile(owner: string, name: string, timeZone: string): Promise<void> {
		await this.#ask(owner, (client) => client.from("profiles").upsert({ id: owner, display_name: name, time_zone: timeZone }, { onConflict: "id" }));
	}

	/** The answer proves the change. */
	async #changeProfile(owner: string, column: "display_name" | "sharing_paused", value: string | boolean): Promise<void> {
		const [row] = await this.#rows(owner, (client) => client.from("profiles").update({ [column]: value }).eq("id", owner).select(column));
		if (row?.[column] !== value) throw new ServerError("unavailable");
	}

	saveName(owner: string, name: string): Promise<void> { return this.#changeProfile(owner, "display_name", name); }
	saveSharingPaused(owner: string, isPaused: boolean): Promise<void> { return this.#changeProfile(owner, "sharing_paused", isPaused); }

	async saveTimeZone(owner: string, timeZone: string): Promise<void> {
		await this.#ask(owner, (client) => client.from("profiles").update({ time_zone: timeZone }).eq("id", owner));
	}

	async upload(owner: string, entry: LogEntry): Promise<void> {
		await this.#ask(owner, (client) => client.from("entries").upsert({ ...toRow(entry), owner_id: owner }, { onConflict: "owner_id,id" }));
	}

	async deleteEntry(owner: string, id: string): Promise<void> {
		await this.#ask(owner, (client) => client.rpc("delete_entry", { entry_id: id }));
	}

	async notifyFriends(): Promise<void> {
		await this.#client.functions.invoke("notify-friends", { timeout: 10_000 }).catch(() => {});
	}

	#page(table: "entries" | "deleted_entries", columns: string, owner: string, after: string | null): Promise<Row[]> {
		return this.#rows(owner, (client) => {
			const query = client.from(table).select(columns).eq("owner_id", owner);
			return (after ? query.gt("id", after) : query).order("id").limit(pageSize);
		});
	}

	async entries(owner: string, after: string | null): Promise<DownloadedEntry[]> {
		const rows = await this.#page("entries", entryColumns, owner, after);
		return rows.map((row) => ({ id: String(row.id), entry: parseEntry(row) }));
	}

	async deletedEntries(owner: string, after: string | null): Promise<string[]> {
		return (await this.#page("deleted_entries", "id", owner, after)).map((row) => String(row.id));
	}

	async deleteAccount(owner: string): Promise<void> {
		const login = await this.#signedIn(owner);
		const saved = this.#storage.getItem(loginKey);
		this.#storage.removeItem(loginKey);
		const { error, response } = await this.#client.functions.invoke("delete-account", { body: {}, headers: { Authorization: login } });
		if (!error) return;
		// Another tab can sign someone in during the wait.
		if (saved && !this.#storage.getItem(loginKey)) this.#storage.setItem(loginKey, saved);
		throw new ServerError(!response ? "noConnection" : response.status === 401 ? "signedOut" : "unavailable");
	}

	async friends(owner: string): Promise<Friend[]> {
		return (await this.#rows(owner, (client) => client.rpc("friends_today"))).flatMap((row) => parseFriend(row) ?? []);
	}

	async setLevel(owner: string, friend: string, level: ShareLevel): Promise<void> {
		const [row] = await this.#rows(owner, (client) =>
			client.from("friend_links").update({ level }).eq("owner_id", owner).eq("viewer_id", friend).select("level"));
		// The answer proves the change. No row means that this friend is gone.
		if (row?.level !== level) throw new ServerError("refused");
	}

	async removeFriend(owner: string, friend: string): Promise<void> {
		await this.#ask(owner, (client) => client.rpc("remove_friend", { other: friend }));
	}

	async block(owner: string, person: string): Promise<void> {
		await this.#ask(owner, (client) => client.rpc("block_user", { other: person }));
	}

	async unblock(owner: string, person: string): Promise<void> {
		await this.#ask(owner, (client) => client.from("blocks").delete().eq("blocker_id", owner).eq("blocked_id", person));
	}

	async blockedPeople(owner: string): Promise<string[]> {
		return (await this.#rows(owner, (client) => client.from("blocks").select("blocked_id").eq("blocker_id", owner))).map((row) => String(row.blocked_id));
	}

	async report(owner: string, person: string, reason: string): Promise<void> {
		await this.#ask(owner, (client) => client.rpc("report_user", { other: person, reason }));
	}

	async createInvite(owner: string): Promise<string> {
		return String(await this.#ask(owner, (client) => client.rpc("create_invite")));
	}

	async acceptInvite(owner: string, code: string): Promise<void> {
		await this.#ask(owner, (client) => client.rpc("accept_invite", { code }));
	}
}

