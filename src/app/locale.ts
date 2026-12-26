/** All words are in English, as in the iPhone app. Dates follow the region of the person's browser. */
export function currentLocale(languages: readonly string[] = navigator.languages): string {
	for (const language of languages) {
		try {
			const { region } = new Intl.Locale(language).maximize();
			if (region) return new Intl.Locale("en", { region }).toString();
		} catch { /* not a language */ }
	}
	return "en-US";
}

/** 1 for Sunday to 7 for Saturday. */
export function firstWeekday(locale: string): number {
	type WithWeek = Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
	const found = new Intl.Locale(locale) as WithWeek;
	// 1 for Monday to 7 for Sunday. Some browsers do not know it.
	const firstDay = (found.getWeekInfo?.() ?? found.weekInfo)?.firstDay ?? 7;
	return firstDay % 7 + 1;
}
