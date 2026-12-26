// What every screen can use.
import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { Account } from "./account/account.ts";
import type { Config } from "./config.ts";
import type { Friends } from "./friends/friends.ts";
import type { LocalDay } from "./model/localDay.ts";
import type { LogEntry } from "./model/logEntry.ts";
import type { EntryStore } from "./storage/entryStore.ts";
import type { AgeGroup, Settings } from "./storage/settings.ts";

/** A log screen that a tab opens. A past day starts at noon there. Without a day, the time is now. */
export type LogRequest =
	| { readonly kind: "poop" | "checkIn"; readonly day?: LocalDay }
	| { readonly kind: "edit"; readonly entry: LogEntry };

/** What the page about the account is called. Someone who tapped "Sign up" must find those words again. */
export type SignInTitle = "Backup" | "Sign up";

export interface App {
	readonly config: Config;
	readonly store: EntryStore;
	readonly settings: Settings;
	/** Null if there are no accounts, and for someone from 13 to 17. The rest of the app works without it. */
	readonly account: Account | null;
	readonly friends: Friends | null;
	readonly ageGroup: AgeGroup;
	/** Such as "en-CA": all words are in English, with the dates of the person's region. */
	readonly locale: string;
	readonly timeZone: string;
	/** Your answer to "Did you log every poop this week?". It is in memory only and counts on the day you gave it. */
	readonly loggedEveryPoop: { readonly day: LocalDay; readonly value: boolean } | null;
	answerLoggedEveryPoop(day: LocalDay, value: boolean): void;
	openLog(request: LogRequest): void;
	/** The log request that is open. */
	readonly logRequest: LogRequest | null;
	openSignIn(title?: SignInTitle): void;
	/** For someone who has turned 18. */
	askAgeAgain(): void;
}

export const AppContext = createContext<App | null>(null);
export const useApp = (): App => useContext(AppContext)!;

export const loggedEveryPoopOn = ({ loggedEveryPoop }: App, day: LocalDay): boolean | null => loggedEveryPoop?.day === day ? loggedEveryPoop.value : null;
