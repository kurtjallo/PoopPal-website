// The values from settings.txt that the web app needs. The page holds them, and all of them are public.

export interface Config {
	readonly appName: string;
	/** Null if there is no way to sign in. The app then has no accounts and never contacts the server. */
	readonly server: { readonly url: string; readonly key: string } | null;
	/** Null hides the choice. */
	readonly googleClientID: string | null;
	readonly hasEmail: boolean;
	/** The key of the check for robots (Cloudflare Turnstile). Null if the server does not ask for it. */
	readonly robotCheckKey: string | null;
}

export function readConfig({ dataset }: HTMLElement): Config {
	const { name = "", url = "", key = "", google, email, robotCheck } = dataset;
	const hasEmail = email === "on";
	return {
		appName: name,
		server: hasEmail || google ? { url, key } : null,
		googleClientID: google || null,
		hasEmail,
		robotCheckKey: robotCheck || null,
	};
}
