// The address after "#" holds the tab and the page, so both have links and survive a refresh. No log, code, or name is ever in it.
// The Back button of the browser closes an open dialog first.
import { useEffect, useRef, useState } from "preact/hooks";

// The entries of closed dialogs would bring an old place on the page back.
history.scrollRestoration = "manual";

const listeners = new Set<() => void>();
const path = () => location.hash.slice(1) || "/";

export function useRoute(): string {
	const [route, setRoute] = useState(path);
	useEffect(() => {
		const update = () => setRoute(path());
		listeners.add(update);
		update();
		return () => { listeners.delete(update); };
	}, []);
	return route;
}

/** Without a new entry in the history. Use a link for everything that a person taps. */
export function replaceRoute(route: string): void {
	history.replaceState(history.state, "", `#${route}`);
	for (const listener of listeners) listener();
}

/** What Back does while a dialog is open. The dialog can stay open, for example to go back one question. */
const dialogs: { back: () => void }[] = [];
/** How many entries of the history belong to open dialogs. */
let depth = Number(history.state?.dialogs ?? 0);
/** True while the browser goes back because a dialog closed. */
let isGoingBack = false;

/** One entry for each open dialog. It waits a moment, because one dialog can close while another opens. */
const settle = () => setTimeout(() => {
	if (isGoingBack || depth === dialogs.length) return;
	if (depth > dialogs.length) {
		isGoingBack = true;
		history.go(dialogs.length - depth);
	} else {
		while (depth < dialogs.length) history.pushState({ dialogs: ++depth }, "");
	}
});

addEventListener("popstate", ({ state }) => {
	depth = Number(state?.dialogs ?? 0);
	if (isGoingBack) isGoingBack = false;
	else if (dialogs.length > depth) dialogs.at(-1)!.back();
	for (const listener of listeners) listener();
	settle();
});

export function useBackButton(back: () => void): void {
	const latest = useRef(back);
	latest.current = back;
	useEffect(() => {
		const dialog = { back: () => latest.current() };
		dialogs.push(dialog);
		settle();
		return () => {
			dialogs.splice(dialogs.indexOf(dialog), 1);
			settle();
		};
	}, []);
}

settle();
