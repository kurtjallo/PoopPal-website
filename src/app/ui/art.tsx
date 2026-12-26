// The drawings: poops, the capybara, and the tab icons. Mirrors StoolShapeArt.swift, MascotView.swift, and TabBar.swift.
// A screen reader skips all of them.
import type { StoolColor, StoolShape, StoolSize } from "../model/logEntry.ts";

const ellipse = (x: number, y: number, rx: number, ry: number) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
const circles = (...all: [x: number, y: number, r: number][]) => all.map(([x, y, r]) => ellipse(x, y, r, r)).join("");
const arc = (x: number, y: number, width: number, rise = 3) => `M${x} ${y}q${width * 0.4} ${-rise} ${width} ${-rise}`;

/** Paths in a space 96 wide and 52 high. The snake is a thick line, and all others are filled. */
const outlines: Record<StoolShape, string> = {
	1: circles([17, 34, 10], [38, 19, 10], [49, 39, 9], [66, 22, 10], [82, 37, 9]),
	2: circles([19, 27, 14], [35, 23, 15], [51, 29, 15], [67, 23, 15], [80, 28, 13]),
	3: "M20 11h56a15 15 0 0 1 0 30h-56a15 15 0 0 1 0-30z",
	4: "M12 35C26 4 40 9 49 25C58 41 72 42 85 18",
	5: ellipse(20, 32, 15, 11) + ellipse(49, 18, 16, 11) + ellipse(76, 34, 15, 10),
	6: "M6 40C3 31 12 30 15 25C19 17 27 21 32 15C38 7 45 13 51 12C59 10 60 19 67 21C74 22 73 30 81 31C90 33 93 44 84 45L12 45C9 45 7 43 6 40z",
	7: `${ellipse(47, 38, 42, 10)}M34 1C39.6 8.8 42 11.2 42 16a8 8 0 0 1-16 0C26 11.2 28.4 8.8 34 1zM61 8C65.2 13.6 67 15.4 67 19a6 6 0 0 1-12 0C55 15.4 56.8 13.6 61 8z`,
};

const highlights: Record<StoolShape, string> = {
	1: arc(12, 31, 3) + arc(33, 16, 3) + arc(45, 36, 3) + arc(61, 19, 3) + arc(78, 34, 3),
	2: arc(12, 21, 7) + arc(30, 14, 8) + arc(62, 14, 8),
	3: arc(16, 19, 17, 0),
	4: "M16 27Q23 16 29 15",
	5: arc(12, 28, 7) + arc(41, 14, 7) + arc(69, 30, 6),
	6: arc(22, 25, 8) + arc(46, 18, 7),
	7: arc(22, 36, 16),
};

const scales: Record<StoolSize, number> = { small: 0.6, medium: 0.8, large: 1 };

/** One poop with a dark lower edge and a highlight. A smaller `size` takes up less of the same space. */
export function StoolArt({ shape, size, color }: { shape: StoolShape; size: StoolSize; color: StoolColor }) {
	const scale = scales[size];
	const [face, kind] = [outlines[shape], shape === 4 ? "tube" : "solid"];
	return (
		<svg class={`stool ${color}`} viewBox="0 -2 96 56" aria-hidden="true">
			<g transform={`translate(${48 * (1 - scale)} ${26 * (1 - scale)}) scale(${scale})`}>
				<path class={`${kind} edge`} d={face} transform="translate(0 4)" />
				<path class={`${kind} edge`} d={face} />
				<path class={`${kind} shade`} d={face} transform="translate(0 4)" />
				<path class={kind} d={face} />
				<path class="shine" d={highlights[shape]} />
				{shape === 3 && <path class="crack" d="M44 13l5 7-5 6M66 39l-4-7 6-7" />}
			</g>
		</svg>
	);
}

const swirl = "M3 21Q0 20 1 17Q2 14 5 14Q3 9 9 8Q14 7 12 1Q18 3 17 8Q21 9 19 14Q23 14 23 17.5Q23 21 20 21z";

/** The small poop that marks a day in the calendar. */
export const PoopSwirl = () => (
	<svg class="stool brown swirl" viewBox="0 0 24 22" width="26" height="24" aria-hidden="true">
		<path class="solid" d={swirl} />
		<path class="shine" d="M7.5 11.5Q8 9.8 10 9.5M4 17.5Q4.5 16 6.5 16" />
	</svg>
);

export type Mood = "hello" | "waiting" | "laughing" | "celebrating" | "friends" | "privacy" | "oops" | "cozy";

/** The app's character. It stays away from a red or black poop. */
export const Mascot = ({ mood, hidden }: { mood: Mood; hidden?: boolean }) => <img class="mascot" src={`/pictures/${mood}.webp`} alt="" hidden={hidden} />;

export type Tab = "home" | "tracker" | "friends" | "settings";

/** The colors stay the same in dark mode. */
export function TabIcon({ tab }: { tab: Tab }) {
	return (
		<svg class="tab-icon" viewBox="0 0 32 32" width="29" height="29" aria-hidden="true">
			{tab === "home" && <>
				<path fill="#FDD62E" d="M4 15L16 4l12 11v11a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" />
				<path fill="none" stroke="#F0473D" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" d="M2.5 16L16 3.5 29.5 16" />
				<rect x="12" y="18" width="8" height="11" rx="2" fill="#8A4A29" />
			</>}
			{tab === "tracker" && <>
				<rect x="3" y="5" width="26" height="24" rx="6" fill="#fff" stroke="#D9CFC7" stroke-width="2" />
				<path fill="#F0473D" d="M3 13v-2a6 6 0 0 1 6-6h14a6 6 0 0 1 6 6v2z" />
				<path fill="#8A4A29" transform="translate(9 14.5) scale(.6 .53)" d={swirl} />
			</>}
			{tab === "friends" && <>
				<circle cx="21" cy="11" r="6" fill="#F0AD59" /><path fill="#F0AD59" d="M11 27a9 9 0 0 1 9-9h2a9 9 0 0 1 9 9q0 1-1 1H12q-1 0-1-1z" />
				<circle cx="12" cy="12" r="7" fill="#D97A2E" /><path fill="#D97A2E" d="M1 28a9 9 0 0 1 9-9h4a9 9 0 0 1 9 9q0 1-1 1H2q-1 0-1-1z" />
			</>}
			{tab === "settings" && <>
				{[0, 45, 90, 135].map((angle) => <rect key={angle} x="12.5" y="2" width="7" height="28" rx="3" fill="#8C71FC" transform={`rotate(${angle} 16 16)`} />)}
				<circle cx="16" cy="16" r="10" fill="#8C71FC" /><circle cx="16" cy="16" r="4.5" fill="#fff" />
			</>}
		</svg>
	);
}
