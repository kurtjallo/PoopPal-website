import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "preact/hooks";
import { currentTimeZone } from "../account/account.ts";
import type { Observable } from "../observable.ts";

/** Draws again after each change of `observable`. */
export function useChanges(observable: Observable | null): void {
	const [, redraw] = useReducer((count: number) => count + 1, 0);
	useEffect(() => observable?.subscribe(() => redraw(undefined)), [observable]);
}

/** The time now. Draws again at the start of each minute, so a new day starts while the screen is open. */
export function useNow(every = 60_000): number {
	const [turn, next] = useReducer((count: number) => count + 1, 0);
	useEffect(() => {
		const update = () => next(undefined);
		const timer = setTimeout(update, every - Date.now() % every);
		// Browsers stop timers in the background.
		document.addEventListener("visibilitychange", update);
		return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", update); };
	}, [turn, every]);
	return Date.now();
}

/** The time zone of the device. It can change while the page is open, for example after a flight. */
export function useTimeZone(): string {
	useNow();
	return currentTimeZone();
}

/**
 * Moves the focus to the title of a new screen, so a screen reader reads it.
 * It happens before the screen is visible. Later, it could take the focus from a field that someone already types in.
 */
export function useFocus<Element extends HTMLElement>(...reasons: unknown[]) {
	const element = useRef<Element>(null);
	useLayoutEffect(() => element.current?.focus({ preventScroll: true }), reasons);
	return element;
}

/** The newest value that nothing covered. */
export function useSeen<Value>(value: Value, isCovered: boolean): Value {
	const seen = useRef(value);
	if (!isCovered) seen.current = value;
	return seen.current;
}

/** One step at a time that can fail. `run` ignores a second tap while the first one works. */
export function useTask(wordsFor: (error: unknown) => string) {
	const [isBusy, setBusy] = useState(false);
	const [errorText, setErrorText] = useState<string | null>(null);
	const isRunning = useRef(false);
	async function run(step: () => Promise<void>, words = wordsFor): Promise<void> {
		if (isRunning.current) return;
		isRunning.current = true;
		setBusy(true);
		try {
			await step();
		} catch (error) {
			setErrorText(words(error));
		} finally {
			isRunning.current = false;
			setBusy(false);
		}
	}
	return { isBusy, run, errorText, setErrorText, clearError: () => setErrorText(null) };
}
