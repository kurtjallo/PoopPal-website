// Health messages and questions. Mirrors AdviceCard, HealthQuestionViews, CalmResult, and TellAnAdult in the iPhone app.
import { useEffect } from "preact/hooks";
import { useApp } from "../context.ts";
import { type ColorAnswer, type ColorQuestion, colorAnswers } from "../health/facts.ts";
import { type Advice, Urgency } from "../health/rules.ts";
import { relativeTime } from "../model/dates.ts";
import { useFocus, useSeen } from "../ui/hooks.ts";
import { CheckMark, type IconName, IconTile } from "../ui/icons.tsx";

/** Only the emergency title gives an order, because its source says to get emergency help right away. */
const titles: Record<Urgency, string> = {
	[Urgency.information]: "Health information",
	[Urgency.soon]: "Health information",
	[Urgency.rightAway]: "Important health information",
	[Urgency.emergency]: "Get emergency help now",
};
const icons: Record<Urgency, IconName> = {
	[Urgency.information]: "info", [Urgency.soon]: "calendar", [Urgency.rightAway]: "stethoscope", [Urgency.emergency]: "phone",
};

export const AdviceCard = ({ advice: { urgency, messages } }: { advice: Advice }) => (
	<article class={`card padded ${urgency === Urgency.information ? "sun" : "advice"}`}>
		<div class="advice-title"><IconTile name={icons[urgency]} color="advice-icon" /><h2 class="heading">{titles[urgency]}</h2></div>
		{messages.map(({ logged, says, source }) => (
			<div key={logged} class="message">
				<p>{logged}</p>
				<p>{says}</p>
				<a class="source" href={source.url} target="_blank" rel="noopener noreferrer">Read more about {source.topic} from {source.name}</a>
			</div>
		))}
	</article>
);

/** Replaces every health message and question for someone under 18. */
export const TellAnAdultCard = () => (
	<article class="card padded advice">
		<h2 class="heading">Tell an adult you trust</h2>
		<p>You logged something that can need a doctor. Show it to a parent or another adult you trust today. If you feel very ill, tell them now, or call your local emergency number.</p>
	</article>
);

function answerWords(answer: ColorAnswer, question: ColorQuestion): [title: string, detail?: string] {
	switch (answer) {
		case "blood": return ["It looked like blood"];
		case "tarry": return ["It was sticky, like tar"];
		case "medicine": return ["Medicine or supplements", "Such as iron pills or Pepto-Bismol"];
		case "food": return question === "red"
			? ["Something I ate or drank", "Such as beets, cranberries, tomato juice, or red food coloring"]
			: ["Something I ate", "Such as blueberries or dark, leafy vegetables"];
		case "unknown": return ["I don't know"];
	}
}

export function ColorQuestionView({ question, occurredAt, now, onAnswer }: {
	question: ColorQuestion;
	/** Says which poop the question is about, when the screen does not show it. */
	occurredAt?: number;
	now: number;
	onAnswer: (answer: ColorAnswer) => void;
}) {
	const { timeZone, locale } = useApp();
	const hint = "Choose the first answer that fits.";
	return (
		<section class="health-question">
			<h2 class="screen-title">{question === "red" ? "What could the red color be?" : "What could the black color be?"}</h2>
			<p class="muted">{occurredAt === undefined ? hint : `${relativeTime(occurredAt, now, timeZone, locale)}. ${hint}`}</p>
			{colorAnswers[question].map((answer) => {
				const [title, detail] = answerWords(answer, question);
				return <AnswerButton key={answer} title={title} detail={detail} onClick={() => onAnswer(answer)} />;
			})}
		</section>
	);
}

export const LoggedEveryPoopView = ({ onAnswer }: { onAnswer: (loggedEveryPoop: boolean) => void }) => (
	<section class="health-question">
		<h2 class="screen-title">Did you log every poop this week?</h2>
		<p class="muted">Your log shows fewer than 3 in the last 7 days.</p>
		<AnswerButton title="Yes, that is all of them" onClick={() => onAnswer(true)} />
		<AnswerButton title="No, some are missing" onClick={() => onAnswer(false)} />
	</section>
);

const AnswerButton = ({ title, detail, onClick }: { title: string; detail?: string; onClick: () => void }) =>
	<button type="button" class="card button answer" onClick={onClick}>{title}{detail && <span class="supporting">{detail}</span>}</button>;

/** Replaces the celebration after a log that needs a question or advice. */
export function CalmResult({ advice, question, isCovered, now, onAnswer }: {
	advice: readonly Advice[];
	question: ColorQuestion | null;
	/** True while a sheet is on top. A change under it counts when the sheet is gone. */
	isCovered: boolean;
	now: number;
	onAnswer: (answer: ColorAnswer) => void;
}) {
	const { ageGroup } = useApp();
	const content = useSeen(JSON.stringify([advice, question]), isCovered);
	const title = useFocus<HTMLHeadingElement>(content);
	useEffect(() => title.current?.closest(".dialog-body")?.scrollTo(0, 0), [content]);
	return (
		<>
			<h1 class="heading saved" ref={title} tabIndex={-1}><CheckMark />Your log is saved</h1>
			{ageGroup === "teen" ? <TellAnAdultCard /> : <>
				{advice.map((advice) => <AdviceCard key={advice.id} advice={advice} />)}
				{question && <ColorQuestionView question={question} now={now} onAnswer={onAnswer} />}
			</>}
		</>
	);
}
