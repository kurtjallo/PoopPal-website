// The rules for what a person types: a name, an email, a code, and a password.
// Mirrors Account/DisplayName.swift, NewPassword in Account/Login.swift, and Settings/EmailSignIn.swift.

export const maxNameLength = 30;
/** Postgres counts code points. One emoji can be several. */
export const lengthOf = (text: string): number => [...text].length;

// JavaScript's own trim() does not remove the same characters as iOS.
const space = "[\\p{Z}\\t-\\r\\u0085\\u200B]";
export const trim = (text: string): string => text.replace(new RegExp(`^${space}+|${space}+$`, "gu"), "");

/** Null if nothing usable is left. A name must not turn the words around it backwards, and must have something to see. */
export function cleanName(text: string): string | null {
	const trimmed = trim(text.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, ""));
	// U+2800 is an empty Braille letter.
	const isVisible = /[^\p{Default_Ignorable_Code_Point}\p{White_Space}\u2800]/u.test(trimmed);
	return isVisible && lengthOf(trimmed) <= maxNameLength ? trimmed : null;
}

/** Only finds typing mistakes. The code proves that the email is real. */
export function cleanEmail(text: string): string | null {
	const email = trim(text);
	return /^[^\s@]+@[^\s@]+$/u.test(email) ? email : null;
}

/** The code can come with spaces when someone pastes it. */
export function cleanCode(text: string): string | null {
	const code = text.replace(/\s/gu, "");
	return /^[0-9]{10}$/.test(code) ? code : null;
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** The same rules as the server, which counts the bytes. It can still refuse a password that is easy to guess. */
export const isPasswordAllowed = (password: string): boolean => characters(password) >= 8 && bytes(password) <= 72;

/** Few people need the longer words, so they show only then. */
export const passwordRule = (password: string): string => bytes(password) > 72
	? "This password is too long. Letters such as é count as two, and an emoji counts as four or more."
	: "Use 8 to 72 characters.";

/** What a person sees as characters, so one emoji is one. */
export const characters = (text: string): number => [...new Intl.Segmenter("en").segment(text)].length;
