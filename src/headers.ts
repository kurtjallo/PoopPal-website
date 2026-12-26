// The security rules of the web app. It may talk to our server, and the other pages may talk to nothing.
import { type Settings, hasAccounts } from "./settings.ts";

/** The worker may load only files of this website. A browser must ask for it each time, or a new release would come late. */
const workerHeaders = `
/app/sw.js
	! Content-Security-Policy
	Content-Security-Policy: default-src 'none'; connect-src 'self'
	Cache-Control: no-cache
`;

/** The part of the _headers file for /app/. The part for all pages is in public/_headers. */
export function appHeaders(settings: Settings): string {
	const robotCheck = settings.EMAIL_SIGN_IN === "on" && settings.TURNSTILE_SITE_KEY ? " https://challenges.cloudflare.com" : "";
	const policy = [
		"default-src 'none'", "style-src 'self'", `script-src 'self'${robotCheck}`, "img-src 'self'", "font-src 'self'", "manifest-src 'self'",
		`connect-src ${hasAccounts(settings) ? settings.SUPABASE_URL : "'none'"}`, robotCheck && `frame-src${robotCheck}`,
		// The only script that may stay in the browser and answer for the app. See src/worker.js.
		`worker-src https://${settings.DOMAIN}/app/sw.js`,
		"base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
	].filter(Boolean).join("; ");
	// Cloudflare joins two values of the same header, and a browser then follows both. The "!" removes the first one.
	return `\n/app/*\n\t! Content-Security-Policy\n\tContent-Security-Policy: ${policy}\n\tX-Robots-Tag: noindex\n${workerHeaders}`;
}
