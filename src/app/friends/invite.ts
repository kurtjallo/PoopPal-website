// The code can add a friend, so keep it in memory only and never log it. It stays after "#", so a browser never sends it.
// Mirrors Friends/InviteLink.swift.

export type OpenedInvite =
	| { readonly kind: "code"; readonly code: string }
	/** An invite link with a missing or damaged code. */
	| { readonly kind: "broken" };

export const openInvite = (code: string): OpenedInvite => /^[A-Za-z0-9_-]{1,128}$/.test(code) ? { kind: "code", code } : { kind: "broken" };
export const inviteLink = (origin: string, code: string): string => `${origin}/i/#${code}`;
