// Runs Cloudflare's check for robots (Turnstile) before a call that can send an email or try a password, so a stranger
// cannot use up the emails for everyone. It loads only then, and only if the settings have a key. Most people see nothing.
// Mirrors Account/RobotCheck.swift of the iPhone app.
import { Observable } from "../observable.ts";
import { ServerError } from "./server.ts";

interface Turnstile {
	render(element: HTMLElement, options: Record<string, unknown>): string;
	remove(id: string): void;
}

const address = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** The person closed the box. Nothing went wrong. */
export class Cancelled extends Error {}

export class RobotCheck extends Observable {
	/** Cloudflare is not sure, and shows a box to tap. */
	needsPerson = false;
	/** The place on the page for that box. */
	box: HTMLElement | null = null;
	#cancel: (() => void) | null = null;

	/** Works for one call to the server, so each call needs a new one. */
	async token(key: string): Promise<string> {
		const turnstile = await load();
		const element = document.createElement("div");
		this.box!.append(element);
		let id: string | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			return await new Promise<string>((resolve, reject) => {
				const fail = () => { reject(new ServerError("robotCheckFailed")); return true; };
				const failAfter = (seconds: number) => { clearTimeout(timer); timer = setTimeout(fail, seconds * 1000); };
				this.#cancel = () => reject(new Cancelled());
				failAfter(30);
				id = turnstile.render(element, {
					sitekey: key, language: "en", appearance: "interaction-only", "feedback-enabled": false,
					retry: "never", "refresh-expired": "never", "refresh-timeout": "never",
					callback: resolve,
					"before-interactive-callback": () => { this.#show(true); failAfter(120); },
					"error-callback": fail, "timeout-callback": fail, "unsupported-callback": fail,
				});
			});
		} finally {
			clearTimeout(timer);
			this.#cancel = null;
			if (id !== undefined) turnstile.remove(id);
			element.remove();
			this.#show(false);
		}
	}

	cancel(): void { this.#cancel?.(); }

	#show(needsPerson: boolean): void {
		this.needsPerson = needsPerson;
		this.changed();
	}
}

let loading: Promise<Turnstile> | null = null;
function load(): Promise<Turnstile> {
	return loading ??= new Promise<Turnstile>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = address;
		script.onload = () => resolve((window as unknown as { turnstile: Turnstile }).turnstile);
		script.onerror = () => { script.remove(); loading = null; reject(new ServerError("noConnection")); };
		document.head.append(script);
	});
}
