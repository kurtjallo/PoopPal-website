// The values from settings.txt, for the pages.
// As an import, so that `npm run dev` shows a change to the file right away.
import text from "../settings.txt?raw";
import { type Name, readSettings } from "./settings.ts";

/** The values for the pages. With DRAFT, as in `npm run dev`, a missing value shows its name. A build stops instead. */
export const settings = readSettings(text, !!process.env.DRAFT);

/** False if the value is empty or "none". */
export const has = (name: Name) => !["", "none"].includes(settings[name]);

/** How people reach us: an email, or a public page if there is no email. */
export const contact = settings.CONTACT_EMAIL
	? { href: `mailto:${settings.CONTACT_EMAIL}`, name: settings.CONTACT_EMAIL, isPublic: false }
	: { href: settings.CONTACT_LINK, name: "our page on GitHub", isPublic: true };

export const date = (value: string) => new Date(value).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHTML = (text: string) => text.replace(/[&<>"']/g, (char) => entities[char]);

/** Puts the values into the text of a guide, which writes them as {{NAME}}. Finished HTML needs `escapeHTML`. */
export function fill(text: string, change = (value: string) => value): string {
	return text.replace(/\{\{(\w+)\}\}/g, (_, name) => {
		if (!Object.hasOwn(settings, name)) throw new Error(`{{${name}}} is not in settings.txt`);
		return change(settings[name as Name]);
	});
}
