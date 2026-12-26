// The words for each choice. Mirrors Design/DisplayNames.swift.
import type { Poop, StoolColor, StoolShape, StoolSize, Symptom } from "./logEntry.ts";

export const shapeNames: Record<StoolShape, string> = {
	1: "Pebbles", 2: "Lumpy log", 3: "Cracked log", 4: "Smooth snake", 5: "Soft blobs", 6: "Mushy", 7: "Liquid",
};

/** What the picture shows, for people who cannot see it. */
export const shapeDescriptions: Record<StoolShape, string> = {
	1: "Separate hard lumps",
	2: "Sausage shape, hard and lumpy",
	3: "Sausage shape with surface cracks",
	4: "Smooth and soft",
	5: "Soft pieces with clear edges",
	6: "Fluffy pieces with ragged edges",
	7: "Watery, with no solid pieces",
};

export const sizeNames: Record<StoolSize, string> = { small: "Small", medium: "Medium", large: "Large" };

export const colorNames: Record<StoolColor, string> = {
	brown: "Brown", green: "Green", yellow: "Yellow", red: "Red", black: "Black", pale: "Pale",
};

export const symptomNames: Record<Symptom, string> = {
	straining: "Straining",
	unfinished: "Feels unfinished",
	tarry: "Tar-like poop",
	fever: "Fever",
	vomiting: "Vomiting",
	dehydration: "Dehydration",
	faint: "Feeling faint",
	confusion: "Confusion",
	visible_blood: "Visible blood",
	mild_pain: "Mild pain",
	severe_pain: "Severe pain",
	high_fever: "High fever",
	cannot_pass_gas: "Cannot pass gas",
	lower_back_pain: "Lower back pain",
	weight_loss: "Weight loss",
};

/** Such as "Smooth snake, medium, brown". */
export const poopWords = ({ shape, size, color }: Poop): string =>
	`${shapeNames[shape]}, ${sizeNames[size].toLowerCase()}, ${colorNames[color].toLowerCase()}`;
