// Lets the app open without a connection, and moves an open page to a new version. The worker itself is src/worker.js.
const prefix = "pooppal-app-";
/** Someone who touched nothing for this long is probably not reading either. */
const pause = 5 * 60_000;

/**
 * `build` is empty while someone works on the site, and if the setting WORKS_OFFLINE is off.
 * `isBusy` is true while something would get lost if the page loaded again now.
 */
export function workOffline(build: string | undefined, isBusy: () => boolean): void {
	const workers = navigator.serviceWorker;
	if (!build || !workers) return;
	let touchedAt = -Infinity;
	for (const kind of ["pointerdown", "keydown", "wheel"]) addEventListener(kind, () => { touchedAt = performance.now(); }, { capture: true, passive: true });

	/** Each new worker keeps one build and deletes the others. So this page is old if only another build is there. */
	const isOld = async () => {
		const builds = (await caches.keys()).filter((name) => name.startsWith(prefix));
		return builds.length > 0 && !builds.includes(prefix + build);
	};
	let waiting: ReturnType<typeof setInterval> | undefined;
	/** An open log, or anything else in a dialog, stays until the person closes it. */
	const loadAgain = () => {
		const isUnnoticed = document.hidden || performance.now() - touchedAt > pause;
		if (isUnnoticed && !isBusy() && !document.querySelector("dialog")) location.reload();
	};
	const look = async () => {
		const worker = workers.controller;
		// It takes over first, and deletes the old build after that.
		if (worker && worker.state !== "activated") return worker.addEventListener("statechange", () => void look(), { once: true });
		if (!await isOld()) return;
		waiting ??= setInterval(loadAgain, 1000);
		loadAgain();
	};
	workers.addEventListener("controllerchange", () => void look());

	/** It fails without a connection, and a browser can refuse it, for example in a private window. */
	const update = async () => {
		try {
			const registration = await workers.getRegistration("/app/");
			await (registration ? registration.update() : workers.register("/app/sw.js", { scope: "/app/", updateViaCache: "none" }));
		} catch { /* the next time */ }
	};
	// After the page, so its own files come first. The browser itself looks for a new version each time the app opens.
	addEventListener("load", update);
	addEventListener("online", update);
	setInterval(update, 3_600_000);
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) return;
		// The person just came back, and has not started anything yet.
		touchedAt = -Infinity;
		void look();
		void update();
	});
}
