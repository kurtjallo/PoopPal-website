// The tabs, the pages, and everything that opens on top of them. Mirrors RootView.swift and PoopPalApp.swift.
import { useEffect, useMemo, useState } from "preact/hooks";
import type { Account } from "./account/account.ts";
import type { GoogleAnswer } from "./account/google.ts";
import type { Config } from "./config.ts";
import { type App, AppContext, type LogRequest, type SignInTitle } from "./context.ts";
import type { Friends } from "./friends/friends.ts";
import type { OpenedInvite } from "./friends/invite.ts";
import { currentLocale } from "./locale.ts";
import { parseID } from "./model/logEntry.ts";
import { AgeQuestion } from "./screens/age.tsx";
import { DeleteAccountSheet } from "./screens/deleteAccount.tsx";
import { FriendPage, FriendsTab } from "./screens/friends.tsx";
import { Home } from "./screens/home.tsx";
import { AcceptInviteSheet } from "./screens/invite.tsx";
import { LogCover } from "./screens/logCover.tsx";
import { Patterns } from "./screens/patterns.tsx";
import { Privacy } from "./screens/privacy.tsx";
import { AccountPage, BlockedPeople, LogNotErased, SettingsTab } from "./screens/settings.tsx";
import { SignInSheet } from "./screens/signIn.tsx";
import { SignUpPage } from "./screens/signUp.tsx";
import { Tracker, type TrackerPlace } from "./screens/tracker.tsx";
import type { EntryStore } from "./storage/entryStore.ts";
import type { AgeGroup, Settings } from "./storage/settings.ts";
import { type Tab, TabIcon } from "./ui/art.tsx";
import { replaceRoute, useRoute } from "./ui/history.ts";
import { useChanges, useTimeZone } from "./ui/hooks.ts";

export interface Parts {
	readonly config: Config;
	readonly store: EntryStore;
	readonly settings: Settings;
	/** Null if there are no accounts. */
	readonly account: Account | null;
	readonly friends: Friends | null;
	/** An invite link that opened this page. Its code is in memory only. */
	readonly invite: OpenedInvite | null;
	/** What Google sent back, if this page just came from there. */
	readonly google: GoogleAnswer | null;
	/** Tells the other tabs that the account or the age changed here. */
	readonly announce: () => void;
}

const tabNames: Record<Tab, string> = { home: "Home", tracker: "Tracker", friends: "Friends", settings: "Settings" };

/** Shows the app only to someone who is 13 or over, and only to adults if it needs an account. */
export function Root(parts: Parts) {
	const { settings, account, announce } = parts;
	const needsAccount = account !== null;
	// An older version let someone from 13 to 17 in without an account.
	const [ageGroup, setAgeGroup] = useState(needsAccount && settings.ageGroup === "teen" ? null : settings.ageGroup);
	// It counts for one sign-in. If it stayed, "Sign in again" after a sign-out would sign the last person in without asking.
	const [google, setGoogle] = useState(parts.google);
	const change = (group: AgeGroup | null) => {
		setAgeGroup(group);
		try {
			settings.ageGroup = group;
			announce();
		} catch { /* The browser saves nothing. The answer then counts until this page closes. */ }
	};
	if (!ageGroup) return <AgeQuestion needsAccount={needsAccount} onAnswer={change} onTooYoung={() => void account?.signOut(false)} />;
	return <Tabs key={ageGroup} {...parts} google={google} forgetGoogle={() => setGoogle(null)} ageGroup={ageGroup} askAgeAgain={() => change(null)} />;
}

function Tabs({ config, store, settings, invite: openedInvite, google, forgetGoogle, ageGroup, askAgeAgain, account, friends }: Parts & {
	ageGroup: AgeGroup; forgetGoogle: () => void; askAgeAgain: () => void;
}) {
	const [logRequest, setLogRequest] = useState<LogRequest | null>(null);
	const [invite, setInvite] = useState(openedInvite);
	const [signInTitle, setSignInTitle] = useState<SignInTitle | null>(account && google ? "Sign up" : null);
	const [isDeletingAccount, setDeletingAccount] = useState(false);
	const [trackerPlace, setTrackerPlace] = useState<TrackerPlace>({ day: null, month: null });
	const locale = useMemo(() => currentLocale(), []);
	useChanges(store);
	useChanges(account);
	useChanges(friends);
	useServerWork(store, account, friends);
	const timeZone = useTimeZone();

	const app: App = {
		config, store, settings, account, friends, ageGroup, locale, timeZone, logRequest, askAgeAgain,
		// A page can still show old values, so the log opens with the saved ones.
		openLog: (request) => {
			const entry = request.kind === "edit" ? store.entries.find(({ id }) => id === request.entry.id) : null;
			setLogRequest(entry ? { kind: "edit", entry } : request.kind === "edit" ? null : request);
		},
		openSignIn: (title = "Sign in") => setSignInTitle(title),
		openDeleteAccount: () => setDeletingAccount(true),
	};
	const tabs = (Object.keys(tabNames) as Tab[]).filter((tab) => tab !== "friends" || ageGroup === "adult");
	// A login can end while a log is open. That log is finished and saved first.
	const isLocked = account !== null && !account.owner && !logRequest;
	const { tab, page } = usePage(tabs, app, isLocked, <Tracker key="" place={trackerPlace} setPlace={setTrackerPlace} />);

	return (
		<AppContext.Provider value={app}>
			{isLocked ? <SignUpPage /> : <>
				<main key={tab + page.key}>{page}</main>
				<nav class="tab-bar" aria-label="Tabs">
					{tabs.map((name) => <a key={name} href={`#/${name === "home" ? "" : name}`} aria-current={name === tab ? "page" : undefined}><TabIcon tab={name} />{tabNames[name]}</a>)}
				</nav>
			</>}
			{account?.logWasNotErased && <LogNotErased account={account} />}
			{/* It stays open after the account is gone, because it asks about the log in this browser. */}
			{isDeletingAccount && account && <DeleteAccountSheet account={account} onClose={() => setDeletingAccount(false)} />}
			{logRequest && <LogCover request={logRequest} onClose={() => setLogRequest(null)} />}
			{/* An open log comes first, so the invite waits. */}
			{invite && !logRequest && <AcceptInviteSheet invite={invite} onClose={() => setInvite(null)} />}
			{signInTitle && account && <SignInSheet title={signInTitle} account={account} google={google} inviteCode={invite?.kind === "code" ? invite.code : null} onClose={() => { setSignInTitle(null); forgetGoogle(); }} />}
		</AppContext.Provider>
	);
}

/** Keeps the backup and the friends up to date. */
function useServerWork(store: EntryStore, account: Account | null, friends: Friends | null): void {
	useEffect(() => {
		if (!account || !friends) return;
		const refresh = () => {
			if (document.visibilityState !== "visible") return;
			void account.appOpened();
			void friends.refresh();
		};
		store.onLogChange = () => account.sync();
		document.addEventListener("visibilitychange", refresh);
		addEventListener("online", refresh);
		refresh();
		return () => {
			store.onLogChange = () => {};
			document.removeEventListener("visibilitychange", refresh);
			removeEventListener("online", refresh);
		};
	}, [account, friends]);
	const owner = account?.owner ?? null;
	useEffect(() => { void friends?.accountChanged(); }, [friends, owner]);
}

/** The screen for the address. An unknown address goes to the nearest screen that exists. */
function usePage(tabs: readonly Tab[], { friends, account, config }: App, isLocked: boolean, tracker: preact.JSX.Element) {
	const route = useRoute();
	const [, first = "", second = ""] = route.split("/");
	const tab = tabs.find((tab) => tab === first) ?? "home";
	const page = (() => {
		const friendID = tab === "friends" && friends ? parseID(second) : null;
		if (friendID) return <FriendPage key={friendID} id={friendID} />;
		switch (`${tab}/${second}`) {
			case "tracker/patterns": return <Patterns key="patterns" />;
			case "settings/privacy": return <Privacy key="privacy" />;
			case "settings/account": return account?.owner ? <AccountPage key="account" account={account} /> : null;
			case "settings/blocked": return account?.owner ? <BlockedPeople key="blocked" friends={friends!} /> : null;
			default: return null;
		}
	})();
	const screens: Record<Tab, () => preact.JSX.Element> = {
		home: () => <Home key="" />, tracker: () => tracker, friends: () => <FriendsTab key="" />, settings: () => <SettingsTab key="" />,
	};
	const expected = page ? route : tab === "home" ? "/" : `/${tab}`;
	useEffect(() => {
		if (route !== expected) replaceRoute(expected);
		document.title = `${isLocked ? "Sign up" : tabNames[tab]} – ${config.appName}`;
	}, [route, expected, isLocked]);
	useEffect(() => scrollTo(0, 0), [expected]);
	return { tab, page: page ?? screens[tab]() };
}
