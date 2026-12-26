// What the server stores and who can see it. The consent page and the Privacy page show the same words.
// Mirrors Settings/PrivacyPoints.swift. A few words are different, because a browser has no Apple login and no notifications.
import { useApp } from "../context.ts";
import { Mascot } from "../ui/art.tsx";
import { CardGroup, Row, TextRow, TileLink } from "../ui/cards.tsx";
import { Page } from "../ui/page.tsx";

export const PrivacyPolicyLink = () => <TileLink title="Privacy policy" icon="page" color="tile-teal" href="/privacy/" isOutside />;

export function PrivacyPoints({ title }: { title?: string }) {
	const { config: { googleClientID, hasEmail, robotCheckKey } } = useApp();
	const account = [
		"Your name, your time zone, and your email.",
		googleClientID && "With Google, also an ID from Google. Google also gives us the name on your Google Account and a link to its picture.",
		hasEmail && "If you choose a password, we keep only a scrambled copy (a hash), not the password itself.",
		"Each login also saves the time, your IP address, and what kind of app connected.",
	];
	const helpers = [
		googleClientID && "If you use Google, that company knows that you use this app.",
		hasEmail && "If you use an email and password, another company delivers our emails with your codes, and it sees your email address.",
		hasEmail && robotCheckKey && "A company called Cloudflare first checks that you are not a robot. It gets your IP address and technical details about your browser, but not your email address or your log.",
	];
	return (
		<CardGroup title={title}>
			<Row title="Your log" detail="Every poop, with the time, shape, size, and color. A log from an older version can also have symptoms and the cause of a color. If you delete a log, only a random ID stays." />
			<Row title="Your account" detail={account.filter(Boolean).join(" ")} />
			<Row title="Friends and safety" detail="Your friends, what you share with each of them, whether sharing is paused, your invites, who you block, and reports by you or about you, with the reported name." />
			<Row title="Notifications" detail="Which new poops your friends have not been told about yet, and when our server last handled a notification about you. Friends with the iPhone app can get notifications. Apple delivers them, and they show your name to your friends." />
			<Row title="What friends see" detail="Your name, and only what you choose for each friend." />
			<Row title="Who else could see it" detail="A company called Supabase runs our server and stores all of this. The server is not locked with a key that only you have. Our team and Supabase could technically read your data." />
			<Row title="Who helps you sign in" detail={helpers.filter(Boolean).join(" ")} />
			<Row title="How to stop" detail="You can delete your account in Settings at any time. This deletes your data from the server, except reports about you, which can stay for up to a year. Backups and technical logs can stay for a limited time." />
			<PrivacyPolicyLink />
		</CardGroup>
	);
}

export function Privacy() {
	const { account } = useApp();
	return (
		<Page title="Privacy" color="blue" back="/settings">
			<Mascot mood="privacy" />
			<CardGroup title="In this browser"><TextRow>{account ? "Your log is in this browser, and a copy is on our server." : "Your log stays in this browser."} The app has no ads and no tracking.</TextRow></CardGroup>
			{account && <PrivacyPoints title="What our server stores" />}
		</Page>
	);
}
