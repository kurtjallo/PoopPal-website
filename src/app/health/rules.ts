// The ten health rules and their messages. Mirrors Health/HealthRules.swift, word for word.
// Do not change a message or a condition here. Change the iPhone app first, and then tests/app/parity shows what is different.
import type { LogEntry, Symptom } from "../model/logEntry.ts";
import { HealthFacts, type HealthQuestion } from "./facts.ts";

/** A higher number is more urgent. */
export const Urgency = { information: 0, soon: 1, rightAway: 2, emergency: 3 } as const;
export type Urgency = (typeof Urgency)[keyof typeof Urgency];

/** One page of a government health agency or a large non-profit hospital. */
export interface HealthSource {
	readonly name: string;
	/** What the page is about, for the link. */
	readonly topic: string;
	readonly url: string;
}

const niddk = (topic: string, page: string): HealthSource =>
	({ name: "NIDDK", topic, url: `https://www.niddk.nih.gov/health-information/digestive-diseases/${page}/symptoms-causes` });
const medlinePlus = (topic: string, page: string): HealthSource =>
	({ name: "MedlinePlus", topic, url: `https://medlineplus.gov/ency/article/${page}.htm` });

const sources = {
	bleeding: niddk("bleeding", "gastrointestinal-bleeding"),
	diarrhea: niddk("diarrhea", "diarrhea"),
	constipation: niddk("constipation", "constipation"),
	color: { name: "Cleveland Clinic", topic: "poop color", url: "https://my.clevelandclinic.org/health/symptoms/stool-poop-color" },
	confusion: medlinePlus("confusion", "003205"),
	dizziness: medlinePlus("dizziness", "003093"),
	abdominalPain: medlinePlus("abdominal pain", "003120"),
	dehydration: medlinePlus("dehydration", "000982"),
	fever: medlinePlus("fever", "003090"),
	blockedBowel: medlinePlus("a blocked bowel", "000260"),
	vomiting: medlinePlus("vomiting", "003117"),
	weightLoss: medlinePlus("weight loss", "003107"),
};

/** What you logged, and then what one named source says about it. The app adds no advice of its own. */
export interface SourcedMessage {
	readonly logged: string;
	/** Must not say more than the page of `source`, and must not be weaker than it. */
	readonly says: string;
	readonly source: HealthSource;
	/** Shown only if you logged this symptom in the last 48 hours. Without it, the message shows whenever the rule applies. */
	readonly symptom?: Symptom;
}

export type RuleID =
	| "bleedingEmergency" | "bleeding" | "looseWithSymptoms" | "sixLooseInADay" | "looseThreeDays"
	| "constipationWithSymptoms" | "constipation" | "unusualColor" | "seriousSymptom" | "symptomToMention";

/** What to show for one matching rule. Show it, but do not save or upload it. */
export interface Advice {
	readonly id: RuleID;
	readonly urgency: Urgency;
	readonly messages: readonly SourcedMessage[];
}

export interface HealthRule extends Advice {
	readonly topic: "bleeding" | "loose" | "constipation" | "color" | "symptoms";
	readonly applies: (facts: HealthFacts) => boolean;
}

export const faintOrConfused: readonly Symptom[] = ["faint", "confusion"];
export const seriousWithLoosePoop: readonly Symptom[] = ["high_fever", "severe_pain", "vomiting", "dehydration", "faint", "confusion"];
export const seriousWithConstipation: readonly Symptom[] = [
	"severe_pain", "vomiting", "fever", "high_fever", "visible_blood", "lower_back_pain", "weight_loss", "cannot_pass_gas",
];
export const seriousAlone: readonly Symptom[] = ["severe_pain", "cannot_pass_gas", "faint", "confusion", "dehydration", "high_fever"];
export const worthMentioning: readonly Symptom[] = ["vomiting", "weight_loss"];

/**
 * Most urgent first. Only the first matching row of each topic is shown. The symptoms topic needs no poop, so it
 * is the safety net. Only the emergency hides it, because each symptom has a source of its own,
 * and that source can say more than the message about the poop.
 */
export const healthRules: readonly HealthRule[] = [
	{
		id: "bleedingEmergency", topic: "bleeding", urgency: Urgency.emergency,
		applies: (facts) => facts.hasPossibleBlood && facts.hasRecent(faintOrConfused),
		messages: [
			{
				logged: "You logged a red, black, tarry, or bloody poop, and you logged feeling faint or confused. Call your local emergency number now.",
				says: "NIDDK, part of the US National Institutes of Health, says that fainting or feeling lightheaded can be a symptom of sudden bleeding in the digestive tract, and that confusion can be a symptom of shock. It says to seek medical help right away for symptoms of sudden bleeding, and emergency medical help right away for symptoms of shock, because shock is life-threatening.",
				source: sources.bleeding,
			},
		],
	},
	{
		id: "bleeding", topic: "bleeding", urgency: Urgency.rightAway,
		applies: (facts) => facts.hasUnexplainedBloodSign,
		messages: [
			{
				logged: "You logged visible blood, a tarry poop, or a red or black color without a known cause.",
				says: "NIDDK, part of the US National Institutes of Health, lists black or tarry stool, and dark or bright red blood mixed with stool, as symptoms of sudden (acute) bleeding in the digestive tract. It says to seek medical help right away if you have symptoms of acute or severe bleeding there.",
				source: sources.bleeding,
			},
		],
	},
	{
		id: "looseWithSymptoms", topic: "loose", urgency: Urgency.rightAway,
		applies: (facts) => facts.hasRecentLoosePoop && facts.hasRecent(seriousWithLoosePoop),
		messages: [
			{
				logged: "You logged a mushy or liquid poop, and one or more of these: high fever, severe pain, vomiting, dehydration, or feeling faint or confused.",
				says: "On its page about diarrhea, NIDDK, part of the US National Institutes of Health, says adults with diarrhea should talk with a doctor right away if they have symptoms such as high fever, severe pain in the abdomen or rectum, frequent vomiting, a change in mental state, or symptoms of dehydration, which may include feeling lightheaded.",
				source: sources.diarrhea,
			},
		],
	},
	{
		id: "sixLooseInADay", topic: "loose", urgency: Urgency.rightAway,
		applies: (facts) => facts.hasSixLoosePoopsInADay,
		messages: [
			{
				logged: "You logged six or more mushy or liquid poops within 24 hours.",
				says: "NIDDK, part of the US National Institutes of Health, says adults with six or more loose stools a day should talk with a doctor right away.",
				source: sources.diarrhea,
			},
		],
	},
	{
		id: "looseThreeDays", topic: "loose", urgency: Urgency.rightAway,
		applies: (facts) => facts.hasLoosePoopsThreeDaysInARow,
		messages: [
			{
				logged: "You logged mushy or liquid poops on 3 days in a row.",
				says: "NIDDK, part of the US National Institutes of Health, says adults with diarrhea that lasts more than 2 days should talk with a doctor right away.",
				source: sources.diarrhea,
			},
		],
	},
	{
		id: "constipationWithSymptoms", topic: "constipation", urgency: Urgency.rightAway,
		applies: (facts) => (facts.isMostlyHard(1) || facts.hasConfirmedFewPoops) && facts.hasThisWeek(seriousWithConstipation),
		messages: [
			{
				logged: "You logged few or hard poops this week, and one or more of these: severe pain, vomiting, fever, blood, lower back pain, weight loss, or not passing gas.",
				says: "NIDDK, part of the US National Institutes of Health, says you should see a doctor right away if you have constipation and any of these: bleeding from your rectum, blood in your stool, constant pain in your abdomen, inability to pass gas, vomiting, fever, lower back pain, or losing weight without trying.",
				source: sources.constipation,
			},
		],
	},
	{
		id: "seriousSymptom", topic: "symptoms", urgency: Urgency.rightAway,
		applies: (facts) => facts.hasRecent(seriousAlone),
		messages: [
			{
				logged: "You logged confusion.",
				says: "MedlinePlus, from the US National Library of Medicine, says to call the local emergency number if confusion has come on suddenly, if this is the first time someone becomes confused for no reason, or if there are other symptoms, such as fever, headache, or feeling faint. It says to contact your health care provider if you have been experiencing confusion.",
				source: sources.confusion,
				symptom: "confusion",
			},
			{
				logged: "You logged feeling faint.",
				says: "MedlinePlus, from the US National Library of Medicine, describes feeling that you might faint as a kind of dizziness. It says to call your local emergency number or go to an emergency room if you are dizzy and have, for example, fainting with loss of alertness for more than a few minutes, chest pain, an irregular heart rate, shortness of breath, weakness, or trouble keeping fluids down. It says to contact your health care provider if you are dizzy for the first time, or if you have new or worsening symptoms.",
				source: sources.dizziness,
				symptom: "faint",
			},
			{
				logged: "You logged severe pain.",
				says: "On its page about abdominal pain, MedlinePlus, from the US National Library of Medicine, says to get medical help right away or call the local emergency number if, for example, you have sudden, sharp abdominal pain, your belly is rigid and hard to the touch, you have blood in your stool, or you are unable to pass stool. It says to contact your health care provider if abdominal pain does not improve in 24 to 48 hours.",
				source: sources.abdominalPain,
				symptom: "severe_pain",
			},
			{
				logged: "You logged dehydration.",
				says: "MedlinePlus, from the US National Library of Medicine, says that severe dehydration is a life-threatening emergency. It says to call the local emergency number if, for example, the person loses consciousness, has any other change in alertness, such as confusion, has a fever over 102°F (38.8°C), or does not get better with treatment.",
				source: sources.dehydration,
				symptom: "dehydration",
			},
			{
				logged: "You logged a high fever.",
				says: "MedlinePlus, from the US National Library of Medicine, says to call the local emergency number if you have a fever and, for example, seem confused, have a seizure, difficulty breathing, a stiff neck, or a very bad headache. It says adults should contact their health care provider right away if, for example, a fever stays at or keeps rising above 103°F (39.4°C), lasts longer than 48 to 72 hours, or is 105°F (40.6°C) or higher, unless it comes down easily with treatment and you are comfortable.",
				source: sources.fever,
				symptom: "high_fever",
			},
			{
				logged: "You logged not passing gas.",
				says: "On its page about a blocked bowel, MedlinePlus, from the US National Library of Medicine, says to contact your health care provider if you cannot pass stool or gas, have a swollen abdomen that does not go away, or keep vomiting.",
				source: sources.blockedBowel,
				symptom: "cannot_pass_gas",
			},
		],
	},
	{
		id: "unusualColor", topic: "color", urgency: Urgency.soon,
		applies: (facts) => facts.hasUnusualColorForMoreThanThreeDays,
		messages: [
			{
				logged: "You have not logged a brown poop for more than 3 days.",
				says: "Cleveland Clinic, a US non-profit medical center, says that poop color most often comes from something you ate, but can be a sign of a health condition. It says to contact a healthcare provider if your poop is any other shade than brown, especially if you have other symptoms, or if it does not go back to brown within a few days.",
				source: sources.color,
			},
		],
	},
	{
		id: "symptomToMention", topic: "symptoms", urgency: Urgency.soon,
		applies: (facts) => facts.hasRecent(worthMentioning),
		messages: [
			{
				logged: "You logged vomiting.",
				says: "MedlinePlus, from the US National Library of Medicine, says to call the local emergency number or go to an emergency room if you think the vomiting is from poisoning, or if you notice blood or dark, coffee-colored material in the vomit. It says to contact your health care provider right away or seek medical care if, for example, you vomited 3 or more times in 1 day, have been vomiting for longer than 24 hours, could not keep any fluids down for 12 hours or more, or have severe belly pain.",
				source: sources.vomiting,
				symptom: "vomiting",
			},
			{
				logged: "You logged weight loss.",
				says: "MedlinePlus, from the US National Library of Medicine, says to contact your health care provider if you have lost more than 10 pounds (4.5 kilograms) or 5% of your normal body weight over 6 to 12 months or less and do not know the reason, or if you have other symptoms in addition to the weight loss.",
				source: sources.weightLoss,
				symptom: "weight_loss",
			},
		],
	},
	{
		id: "constipation", topic: "constipation", urgency: Urgency.information,
		applies: (facts) => facts.isMostlyHard(2) || facts.hasConfirmedFewPoops,
		messages: [
			{
				logged: "You logged few or hard poops this week.",
				says: "NIDDK, part of the US National Institutes of Health, lists fewer than three bowel movements a week, and hard, dry, or lumpy stools, as symptoms of constipation. It says you should see a doctor if your symptoms do not go away with self-care, or if you have a family history of colon or rectal cancer.",
				source: sources.constipation,
			},
		],
	},
];

/** The rule with only the messages to show. */
export const adviceFor = ({ id, urgency, messages }: HealthRule, facts: HealthFacts): Advice =>
	({ id, urgency, messages: messages.filter(({ symptom }) => !symptom || facts.hasRecent([symptom])) });

export interface HealthCheck {
	/** Most urgent first. */
	readonly advice: readonly Advice[];
	/** Ask these in order. An unanswered color question replaces its warning, so do not drop it. */
	readonly questions: readonly HealthQuestion[];
}

/**
 * `entries` is the whole history, in any order. A shortened history hides the constipation question.
 * `loggedEveryPoop` is the answer to that question, or null. Use it for the current day only.
 */
export function checkHealth(entries: readonly LogEntry[], now: number, timeZone: string, loggedEveryPoop: boolean | null = null): HealthCheck {
	const facts = new HealthFacts(entries, now, timeZone, loggedEveryPoop);
	const shownTopics = new Set<HealthRule["topic"]>();
	const matches = healthRules.filter((rule) => {
		if (!rule.applies(facts) || shownTopics.has(rule.topic)) return false;
		shownTopics.add(rule.topic);
		return true;
	});
	const isEmergency = matches.some((rule) => rule.urgency === Urgency.emergency);
	const questions = facts.unansweredColors;
	if (facts.needsLoggedEveryPoopAnswer) questions.push({ kind: "loggedEveryPoop" });
	return {
		advice: matches.filter((rule) => rule.topic !== "symptoms" || !isEmergency).map((rule) => adviceFor(rule, facts)),
		questions,
	};
}

/** The character never appears next to a health question or any advice, because it could look like a joke. */
export const allowsMascot = ({ advice, questions }: HealthCheck): boolean => advice.length === 0 && questions.length === 0;

/** For someone under 18. True if an adult would see a serious message, or the question that leads to one. */
export const needsAnAdult = ({ advice, questions }: HealthCheck): boolean =>
	advice.some(({ urgency }) => urgency >= Urgency.soon) || questions.some(({ kind }) => kind === "color");
