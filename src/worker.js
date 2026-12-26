// Keeps the files of the web app in the browser, so that it opens without a connection. See "Without a connection" in the README.
// It is a service worker: a script that answers the requests of the pages in /app/. src/offline.ts fills in the two values.
// It knows only the files on its list. It never sees an answer of our server, Google, or Cloudflare, and nothing about a person.
const build = "";
/** The address of each file of this build, with its SHA-256. */
const files = {};

const prefix = "pooppal-app-";
const cacheName = prefix + build;

/** All files of this build, or none. A wrong file can come from a server that does not have the whole release yet, or from the sign-in page of a Wi-Fi. */
async function keepFiles() {
	const cache = await caches.open(cacheName);
	try {
		await Promise.all(Object.entries(files).map(async ([path, hash]) => {
			const answer = await fetch(path, { cache: "no-cache", redirect: "error", signal: AbortSignal.timeout(60_000) });
			const digest = await crypto.subtle.digest("SHA-256", await answer.clone().arrayBuffer());
			const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
			if (!answer.ok || actual !== hash) throw new Error(`${path} is not from this build`);
			await cache.put(path, answer);
		}));
	} catch (error) {
		await caches.delete(cacheName);
		throw error;
	}
	// An open page still runs the old program, and loads itself again when nothing can get lost. See src/app/offline.ts.
	await skipWaiting();
}

async function start() {
	for (const name of await caches.keys()) if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
	await clients.claim();
}

const answer = async (request, path) => await (await caches.open(cacheName)).match(path) ?? fetch(request);

addEventListener("install", (event) => event.waitUntil(keepFiles()));
addEventListener("activate", (event) => event.waitUntil(start()));
addEventListener("fetch", (event) => {
	const { method, url } = event.request;
	const { origin, pathname } = new URL(url);
	// The browser handles everything else by itself, as if this script did not exist.
	if (method === "GET" && origin === location.origin && Object.hasOwn(files, pathname)) event.respondWith(answer(event.request, pathname));
});
