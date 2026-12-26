// A small Supabase in memory, for the tests that need a slow or broken server. It follows the rules of the SQL in the PoopPal
// repository, but it is not the real one: stack.sh starts that.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

const base64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const refused = (code, message, status = 400) => ({ status, body: { code, message, details: null, hint: null } });
const headers = {
	"access-control-allow-origin": "*", "access-control-max-age": "600", "access-control-allow-methods": "*,PATCH,DELETE",
	"access-control-allow-headers": "*,authorization,apikey,x-client-info,content-type,prefer,content-profile,accept-profile,x-supabase-api-version,x-region,x-retry-count",
};

export async function startSmallServer() {
	/** By email: { id, profile, entries, deleted, friends }. */
	const people = new Map();
	const tokens = new Map();
	const server = {
		/** Every request that arrived. */
		calls: [],
		/** Can break a call: gets { method, path, search, body }, and returns { before, after, status, body, isLost, isDropped } or nothing. */
		fault: () => undefined,
		/** The clock of the server. */
		now: () => Date.now(),
		/** Makes a finished account. Any password works. */
		addPerson(email, name = "Alex") {
			const id = randomUUID();
			const person = { id, email, profile: { id, display_name: name, time_zone: "America/New_York", sharing_paused: false }, entries: new Map(), deleted: new Set(), friends: new Map() };
			people.set(email, person);
			return person;
		},
	};

	function login({ id, email }) {
		const expires_at = Math.floor(server.now() / 1000) + 3600;
		const access_token = `${base64({ alg: "HS256", typ: "JWT" })}.${base64({ sub: id, exp: expires_at, session: randomUUID() })}.c2ln`;
		const refresh_token = randomUUID();
		tokens.set(access_token, { email, expires_at });
		tokens.set(refresh_token, { email });
		return { access_token, refresh_token, token_type: "bearer", expires_in: 3600, expires_at, user: { id, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, identities: [] } };
	}

	function answerLogin(path, search, body) {
		if (path === "settings") return { status: 200, body: { disable_signup: false, external: { email: true, google: true } } };
		if (path !== "token") return { status: path === "logout" ? 204 : 200, body: {} };
		const person = people.get(search.get("grant_type") === "password" ? body.email : tokens.get(body.refresh_token)?.email);
		return person ? { status: 200, body: login(person) } : { status: 400, body: { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" } };
	}

	function answer(method, path, search, authorization, body) {
		if (path.startsWith("/auth/v1/")) return answerLogin(path.slice(9), search, body);
		const token = tokens.get(authorization?.slice(7));
		if (!token?.expires_at) return refused("42501", "permission denied", 401);
		if (token.expires_at * 1000 < server.now()) return refused("PGRST303", "JWT expired", 401);
		const { profile, entries, deleted, friends } = people.get(token.email);
		const page = (ids) => [...ids].filter((id) => id > (search.get("id")?.replace("gt.", "") ?? "")).sort().slice(0, Number(search.get("limit") ?? 1000));
		switch (`${method} ${path.replace("/rest/v1/", "")}`) {
			case "GET profiles": return { status: 200, body: [profile] };
			case "PATCH profiles": return { status: 200, body: [Object.assign(profile, body)] };
			case "GET entries": return { status: 200, body: page(entries.keys()).map((id) => entries.get(id)) };
			case "GET deleted_entries": return { status: 200, body: page(deleted).map((id) => ({ id })) };
			case "POST entries":
				if (!deleted.has(body.id)) entries.set(body.id, body);
				return { status: 201 };
			case "POST rpc/delete_entry":
				deleted.add(body.entry_id);
				entries.delete(body.entry_id);
				return { status: 204 };
			case "POST rpc/friends_today": return { status: 200, body: [...friends.values()] };
			default: return { status: 200, body: [] };
		}
	}

	const http = createServer(async (request, response) => {
		if (request.method === "OPTIONS") return response.writeHead(200, headers).end();
		// Stands in for Cloudflare's check for robots. It lets everyone in, and nobody sees a box.
		if (request.url.startsWith("/turnstile/")) {
			return response.writeHead(200, { "content-type": "text/javascript" })
				.end(`window.turnstile = { remove() {}, render(element, options) { setTimeout(() => options.callback("token")); return "id"; } };`);
		}
		let text = "";
		for await (const part of request) text += part;
		const { pathname: path, searchParams: search } = new URL(request.url, "http://server");
		const call = { method: request.method, path, search, body: text ? JSON.parse(text) : null };
		server.calls.push(call);
		const fault = await server.fault(call) ?? {};
		if (fault.isDropped) return request.socket.destroy();
		await fault.before;
		const { status, body } = fault.status ? fault : answer(call.method, path, search, request.headers.authorization, call.body);
		await fault.after;
		if (fault.isLost) return request.socket.destroy();
		response.writeHead(status, { ...headers, "content-type": "application/json" }).end(body === undefined || status === 204 ? "" : JSON.stringify(body));
	});
	await new Promise((done) => http.listen(0, "127.0.0.1", done));
	const url = `http://127.0.0.1:${http.address().port}`;
	return Object.assign(server, {
		url,
		robotCheck: url,
		key: "sb_publishable_test",
		close() { http.closeAllConnections(); http.close(); },
	});
}

/** A promise that the test opens by hand. */
export function gate() {
	let open;
	const wait = new Promise((done) => { open = done; });
	return { open, wait };
}
