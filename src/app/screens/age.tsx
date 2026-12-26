// Asks for the age once in each browser. Mirrors Health/AgeGate.swift. Apple's own question is only on iPhones.
import { useState } from "preact/hooks";
import type { AgeGroup } from "../storage/settings.ts";
import { Mascot } from "../ui/art.tsx";
import { useFocus } from "../ui/hooks.ts";

export function AgeQuestion({ onAnswer }: { onAnswer: (group: AgeGroup) => void }) {
	const [isTooYoung, setTooYoung] = useState(false);
	const heading = useFocus<HTMLHeadingElement>(isTooYoung);
	if (isTooYoung) {
		return (
			<main class="page calm no-tabs">
				<div class="column health-question">
					<h1 class="screen-title" ref={heading} tabIndex={-1}>PoopPal is for people who are 13 or over</h1>
					<p class="muted">If you are worried about your poop, talk to a parent or another adult you trust.</p>
					<button type="button" class="btn outline" onClick={() => setTooYoung(false)}>Go back</button>
				</div>
			</main>
		);
	}
	return (
		<main class="page home blue no-tabs">
			<header class="tiles"><h1 class="bubble" ref={heading} tabIndex={-1}>Welcome to PoopPal!</h1><Mascot mood="hello" /></header>
			<div class="column health-question">
				<h2 class="screen-title">How old are you?</h2>
				<p class="muted">Your answer stays in this browser.</p>
				{/* All three look the same, so none of them seems to be the right answer. */}
				<button type="button" class="btn outline" onClick={() => onAnswer("adult")}>18 or over</button>
				<button type="button" class="btn outline" onClick={() => onAnswer("teen")}>13 to 17</button>
				<button type="button" class="btn outline" onClick={() => setTooYoung(true)}>Under 13</button>
			</div>
		</main>
	);
}
