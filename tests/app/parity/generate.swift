import Foundation

// Run it with generate.sh. Every answer comes from the app's own code. The questions are random, but the same in each run.

/// SplitMix64, so the same seed gives the same logs on every Mac.
nonisolated struct Seeded: RandomNumberGenerator {
	var state: UInt64
	mutating func next() -> UInt64 {
		state &+= 0x9E37_79B9_7F4A_7C15
		var z = state
		z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
		z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
		return z ^ (z >> 31)
	}
}

private typealias JSON = Any
private let hour = 3600.0
private let day = 24 * hour
private let zones = [
	"America/New_York", "Europe/Berlin", "Asia/Kolkata", "Pacific/Kiritimati", "Pacific/Pago_Pago", "Australia/Lord_Howe",
	"Asia/Kathmandu", "America/St_Johns", "Pacific/Chatham", "Africa/Casablanca", "America/Santiago", "Asia/Tehran", "UTC",
].map { TimeZone(identifier: $0)! }

/// JSON has null, but Swift does not mix it with other values by itself.
private func or(_ value: JSON?) -> JSON { value ?? NSNull() }
private func ms(_ date: Date) -> Int { Int((date.timeIntervalSince1970 * 1000).rounded()) }
private func date(_ ms: Int) -> Date { Date(timeIntervalSince1970: Double(ms) / 1000) }

private func uuid(_ random: inout Seeded) -> UUID {
	let (a, b) = (random.next(), random.next())
	let bytes = withUnsafeBytes(of: (a, b)) { Array($0) }
	return NSUUID(uuidBytes: bytes) as UUID
}

/// Short, because there are many: [time, day, symptoms, on period, shape, size, color, cause], with numbers for the choices.
private func short(_ entry: LogEntry) -> [JSON] {
	let symptoms = Symptom.allCases.enumerated().filter { entry.symptoms.contains($1) }.map(\.offset)
	guard let poop = entry.poop else { return [ms(entry.occurredAt), entry.localDay.text, symptoms, entry.isOnPeriod] }
	return [
		ms(entry.occurredAt), entry.localDay.text, symptoms, entry.isOnPeriod, poop.shape.rawValue, StoolSize.allCases.firstIndex(of: poop.size)!,
		StoolColor.allCases.firstIndex(of: poop.color)!, poop.colorCause.map { ColorCause.allCases.firstIndex(of: $0)! } ?? -1,
	]
}

// MARK: Random logs

/// Each history has a character, so that every rule matches often enough.
private func history(_ random: inout Seeded, now: Date, zone: TimeZone, wholeSeconds: Bool) -> [LogEntry] {
	let count = [0, 1, 2, 3, 5, 8, 13, 21, 34].randomElement(using: &random)!
	let span = [day, 2 * day, 4 * day, 8 * day, 16 * day, 90 * day].randomElement(using: &random)!
	let shapes: [StoolShape] = [StoolShape.allCases, [.mushy, .liquid], [.pebbles, .lumpyLog, .smoothSnake], [.smoothSnake]].randomElement(using: &random)!
	let colors: [StoolColor] = [StoolColor.allCases, [.brown], [.brown, .brown, .brown, .red, .black], [.green, .yellow, .pale]].randomElement(using: &random)!
	let symptomChance = [0, 0.1, 0.5].randomElement(using: &random)!
	let periodChance = [0, 0.1, 0.5].randomElement(using: &random)!
	var entries: [LogEntry] = []
	for _ in 0..<count {
		var time = now - Double.random(in: -0.02...1, using: &random) * span
		time = wholeSeconds ? Date(timeIntervalSince1970: time.timeIntervalSince1970.rounded()) : date(ms(time))
		var symptoms: Set<Symptom> = []
		if Double.random(in: 0...1, using: &random) < symptomChance {
			for _ in 0..<Int.random(in: 1...3, using: &random) { symptoms.insert(Symptom.allCases.randomElement(using: &random)!) }
		}
		var kind = LogEntry.Kind.checkIn
		if Int.random(in: 0..<8, using: &random) > 0 {
			var poop = Poop(shape: shapes.randomElement(using: &random)!, size: StoolSize.allCases.randomElement(using: &random)!, color: colors.randomElement(using: &random)!)
			if [.red, .black].contains(poop.color) { poop.colorCause = [nil, .food, .medicine, .unknown].randomElement(using: &random)! }
			kind = .poop(poop)
		}
		// Sometimes the person logged it on a journey.
		let there = Int.random(in: 0..<10, using: &random) == 0 ? zones.randomElement(using: &random)! : zone
		entries.append(LogEntry(id: uuid(&random), kind: kind, occurredAt: time, timeZone: there, symptoms: symptoms, isOnPeriod: Double.random(in: 0...1, using: &random) < periodChance))
	}
	return entries
}

/// Logs that stand exactly on a limit, and one second on each side of it.
private func edges(now: Date, zone: TimeZone, _ random: inout Seeded) -> [[LogEntry]] {
	func poop(_ time: Date, _ shape: StoolShape = .smoothSnake, _ color: StoolColor = .brown, cause: ColorCause? = nil, _ symptoms: Set<Symptom> = []) -> LogEntry {
		LogEntry(id: uuid(&random), kind: .poop(Poop(shape: shape, size: .medium, color: color, colorCause: cause)), occurredAt: time, timeZone: zone, symptoms: symptoms)
	}
	func checkIn(_ time: Date, _ symptoms: Set<Symptom>) -> LogEntry {
		LogEntry(id: uuid(&random), kind: .checkIn, occurredAt: time, timeZone: zone, symptoms: symptoms)
	}
	var all: [[LogEntry]] = []
	for nudge in [-1.0, 0, 1] {
		let (week, recent) = (now - 7 * day + nudge, now - 2 * day + nudge)
		for color in [StoolColor.red, .black] {
			for cause in [nil, ColorCause.unknown, .food, .medicine] {
				all.append([poop(week, .smoothSnake, color, cause: cause)])
				all.append([poop(week, .smoothSnake, color, cause: cause), checkIn(recent, [.faint])])
				all.append([poop(now, .smoothSnake, color, cause: cause, [.tarry]), checkIn(recent, [.confusion])])
			}
		}
		for symptom in Symptom.allCases {
			all.append([checkIn(recent, [symptom])])
			all.append([checkIn(week, [symptom]), poop(now, .pebbles)])
			all.append([checkIn(recent, [symptom]), poop(now - hour, .liquid)])
			all.append([poop(week - hour), checkIn(now - 3 * day, [symptom])])
		}
		// Six loose poops, with the first and the last close to 24 hours apart, and the last close to 48 hours ago.
		for last in [now, recent] {
			all.append((0..<6).map { poop(last - (day + nudge) * Double($0) / 5, .mushy) })
			all.append((0..<6).map { poop(last - (day + nudge) * Double($0) / 5, $0 == 3 ? .softBlobs : .liquid) })
		}
	}
	for start in 0...3 {
		all.append((0..<3).map { poop(now - Double(start + $0) * day, .liquid) })
		for length in 1...6 {
			for gap in 1...4 { all.append((0..<length).map { poop(now - Double(start) * day - Double($0 * gap) * day, .smoothSnake, .green) }) }
		}
	}
	for poops in 0...4 {
		for hard in 0...poops {
			all.append((0..<poops).map { poop(now - Double($0 + 1) * 1.2 * day, $0 < hard ? .lumpyLog : .smoothSnake) } + [poop(now - 9 * day)])
			all.append((0..<poops).map { poop(now - Double($0 + 1) * 1.2 * day, $0 < hard ? .lumpyLog : .smoothSnake) })
		}
	}
	// For the rhythm: 9 to 11 poops on 3 to 5 days.
	for poops in 9...11 { for days in 1...6 { for step in 1...3 { all.append((0..<poops).map { poop(now - Double($0 % days * step) * day - Double($0) * 60) }) } } }
	return all
}

// MARK: The app's answers

private func answer(_ advice: [Advice]) -> [JSON] {
	advice.map { advice in
		let rule = HealthRule.all.first { $0.advice.id == advice.id }!
		return ["\(advice.id)", advice.messages.map { rule.advice.messages.firstIndex(of: $0)! }]
	}
}

private func answer(_ rhythm: PatternsSummary.Rhythm) -> [JSON] {
	switch rhythm {
	case .needsMorePoops(let count): ["needsMorePoops", count]
	case .needsMoreDays(let count): ["needsMoreDays", count]
	case .timesADay(let count): ["timesADay", count]
	case .everyDays(let count): ["everyDays", count]
	}
}

private func answer(_ comparison: PatternsSummary.PeriodComparison) -> [JSON] {
	switch comparison {
	case .needsMoreDays(let onPeriod, let other): [PatternsSummary.periodHint(onPeriod: onPeriod, other: other)]
	case .ready(let onPeriod, let other): [onPeriod, other].map { [$0.days, $0.poops, $0.commonShape.rawValue, $0.average] as [JSON] }
	}
}

private func question(_ entries: [LogEntry], now: Date, zone: TimeZone, _ random: inout Seeded) -> [String: JSON] {
	let logged = [nil, true, false].randomElement(using: &random)!
	let check = checkHealth(entries, now: now, timeZone: zone, loggedEveryPoop: logged)
	func index(_ id: UUID) -> Int { entries.firstIndex { $0.id == id }! }

	var results: [JSON] = []
	for index in Set([entries.count - 1, 0, Int.random(in: 0..<max(1, entries.count), using: &random)]).sorted() where entries.indices.contains(index) {
		let result = LogResult(for: entries[index], in: entries, now: now, timeZone: zone, loggedEveryPoop: logged)
		switch result {
		case .celebrate: results.append([index])
		case .calm(let advice, let question): results.append([index, answer(advice), or(question.map { "\($0)" }), result.needsAnAdult])
		}
	}

	let summary = PatternsSummary(entries: entries, now: now, timeZone: zone)
	let calendar = HistoryCalendar(entries: entries, now: now, timeZone: zone)
	let chosen = LocalDay(now + Double.random(in: -40...3, using: &random) * day, in: zone)
	let shown = calendar.shownDay(chosen)
	let notYet = [nil, calendar.today, calendar.today.adding(days: -1)].randomElement(using: &random)!
	let today: JSON = switch TodayCard(entries: entries, now: now, timeZone: zone, notYetDay: notYet) {
	case .question: "question"
	case .notYet: "notYet"
	case .poops(let poops): poops.map { index($0.id) }
	}
	return [
		"now": ms(now), "zone": zone.identifier, "loggedEveryPoop": or(logged), "entries": entries.map(short),
		"advice": answer(check.advice), "mascot": check.allowsMascot, "adult": check.needsAnAdult,
		"questions": check.questions.map { question -> JSON in
			switch question {
			case .color(let color, let id): ["\(color)", index(id)]
			case .loggedEveryPoop: "loggedEveryPoop"
			}
		},
		"results": results,
		"rhythm": answer(summary.rhythm), "headline": summary.headline, "lastDay": summary.lastDayText,
		"days": [summary.days[0].firstDay.text, summary.days.map { or($0.poops) }] as [JSON],
		"weeks": [summary.weeks[0].firstDay.text, summary.weeks.map { or($0.poops) }] as [JSON],
		"shapes": summary.shapes.map { [$0.choice.rawValue, $0.poops] },
		"sizes": summary.sizes.map { [$0.choice.rawValue, $0.poops] as [JSON] },
		"colors": summary.colors.map { [$0.choice.rawValue, $0.poops] as [JSON] },
		"period": or(summary.period.map(answer)),
		"calendar": [
			chosen.text, shown.text, calendar.shownMonth(HistoryMonth(containing: chosen), for: shown).firstDay.text, calendar.lastMonth.firstDay.text,
			calendar.canOpen(chosen), calendar.canAdd(on: chosen), calendar.entries(on: shown).map { index($0.id) },
		] as [JSON],
		"notYet": or(notYet?.text), "today": today,
	]
}

// MARK: Days and words

private func days(_ random: inout Seeded) -> [JSON] {
	// Each clock change of some years, and random moments.
	var moments: [(Date, TimeZone)] = []
	for zone in zones + ["Pacific/Apia", "Asia/Beirut", "America/Sao_Paulo", "Europe/London", "Africa/Cairo"].map({ TimeZone(identifier: $0)! }) {
		var change = Date(timeIntervalSince1970: 1_262_304_000) // 2010
		while let next = zone.nextDaylightSavingTimeTransition(after: change), next < Date(timeIntervalSince1970: 1_798_761_600) {
			for nudge in [-hour, -1, 0, 1, hour, 12 * hour] { moments.append((next + nudge, zone)) }
			change = next + 200 * (random.next() % 2 == 0 ? 1 : 5) * day
		}
		for _ in 0..<40 { moments.append((date(Int.random(in: 0...1_830_000_000_000, using: &random)), zone)) }
	}
	return moments.map { moment, zone in
		let day = LocalDay(moment, in: zone)
		let other = day.adding(days: Int.random(in: -800...800, using: &random))
		return [ms(moment), zone.identifier, day.text, ms(day.noon(in: zone)), day.weekday, other.text, other.days(since: day)]
	}
}

private func months() -> [JSON] {
	var month = HistoryMonth(containing: LocalDay("2023-11-30")!)
	return (0..<30).map { index in
		defer { month = month.next }
		let first = index % 7 + 1
		return [
			month.firstDay.text, first, month.previous.firstDay.text, month.next.firstDay.text, month.weeks(firstWeekday: first).map { $0.map { or($0?.text) } },
			month.firstDay.monthText, month.firstDay.monthName, month.firstDay.adding(days: index).longText, month.firstDay.adding(days: index).shortText,
		]
	}
}

private func relativeTexts(_ random: inout Seeded) -> [JSON] {
	// The app reads the real clock here, so only the distance to today is kept.
	let today = LocalDay(.now, in: .current).noon(in: .current)
	let near: [JSON] = (-1...1).flatMap { offset in
		[0, 7.25, 11.5, 12, 23.75].map { clock in
			let moment = Calendar.current.date(byAdding: .day, value: offset, to: today)! + (clock - 12) * hour
			return [offset, Int(clock * 60), moment.relativeText] as JSON
		}
	}
	let far: [JSON] = (0..<40).map { _ in
		let moment = date(Int.random(in: 946_684_800_000...1_700_000_000_000, using: &random))
		return [
			ms(moment), moment.relativeText, moment.formatted(date: .abbreviated, time: .shortened),
			moment.formatted(Date.FormatStyle(date: .abbreviated, time: .shortened)), moment.formatted(Date.FormatStyle(date: .omitted, time: .shortened)),
		] as JSON
	}
	return [near, far]
}

private func friendWords(_ random: inout Seeded) -> [JSON] {
	(0..<600).map { _ in
		let zone = zones.randomElement(using: &random)!
		let now = date(Int.random(in: 1_700_000_000_000...1_830_000_000_000, using: &random))
		let loadedAt = now - [0, 60, 6 * hour, 30 * hour].randomElement(using: &random)!
		let times = (0..<Int.random(in: 0...3, using: &random)).map { _ in date(ms(now - Double.random(in: 0...3, using: &random) * day)) }.sorted()
		let last = Bool.random(using: &random) ? date(ms(now - Double.random(in: 0...60, using: &random) * day)) : nil
		let sharing: Friend.Sharing = switch Int.random(in: 0..<8, using: &random) {
		case 0: .nothing
		case 1: .yesNo(poopedToday: true)
		case 2: .yesNo(poopedToday: false)
		default: .times(times.map { SharedPoop(date: $0) }, last: last)
		}
		let words = FriendWords(now: now, loadedAt: loadedAt, timeZone: zone, locale: Locale(identifier: "en_US"))
		let question: JSON = switch sharing {
		case .nothing: "nothing"
		case .yesNo(let pooped): pooped
		case .times(let poops, let last): [poops.map { ms($0.date) }, or(last.map(ms))] as [JSON]
		}
		let card = words.countAndTimes(of: sharing)
		return [
			ms(now), ms(loadedAt), zone.identifier, question, words.summary(of: sharing), or(card.map { [$0.count, $0.times] }),
			or(words.lastTime(of: sharing)), words.time(loadedAt),
		]
	}
}

private func names(_ random: inout Seeded) -> [JSON] {
	let pieces = [
		"Alex", "Bo", " ", "  ", "\t", "\n", "\r\n", "\u{85}", "\u{A0}", "\u{1680}", "\u{2003}", "\u{2028}", "\u{2029}", "\u{202F}", "\u{3000}", "\u{200B}",
		"\u{200C}", "\u{200D}", "\u{2060}", "\u{FEFF}", "\u{00AD}", "\u{034F}", "\u{061C}", "\u{200E}", "\u{200F}", "\u{202A}", "\u{202E}", "\u{2066}", "\u{2069}",
		"\u{2800}", "\u{3164}", "\u{115F}", "\u{FE0F}", "\u{E0041}", "\u{0}", "\u{7}", "\u{1B}", "\u{7F}", "\u{180E}", "é", "e\u{301}", "ü", "ß", "李", "🐹", "👩‍👩‍👧‍👦", "🇨🇦",
		"<script>", "\"", "'", "&", "%00", "=1+1", "Scunthorpe", "'; drop table", "{{NAME}}", String(repeating: "a", count: 28),
	]
	var all = pieces + ["", String(repeating: "x", count: 30), String(repeating: "x", count: 31), " " + String(repeating: "x", count: 30) + " "]
	for _ in 0..<1500 { all.append((0..<Int.random(in: 1...5, using: &random)).map { _ in pieces.randomElement(using: &random)! }.joined()) }
	return all.map { [$0, or(DisplayName.clean($0))] }
}

private func typed(_ random: inout Seeded) -> [String: JSON] {
	let emails = ["a@b", " a@b.co ", "a@b.co\n", "a b@c", "a@", "@b", "a@@b", "a@b@c", "", "é@ü.de", "a@b c", "\u{A0}a@b\u{A0}", "a\u{200B}@b", "a\u{A0}b@c", "A+1@x.y"]
	let codes = ["1234567890", " 12345 67890\n", "123456789", "12345678901", "123456789a", "１２３４５６７８９０", "12345-67890", "", "12345\u{A0}67890"]
	let passwords = ["", "1234567", "12345678", "        ", String(repeating: "a", count: 72), String(repeating: "a", count: 73), String(repeating: "é", count: 36), String(repeating: "é", count: 37), "👩‍👩‍👧‍👦👩‍👩‍👧‍👦", "👩‍👩‍👧‍👦1234567", "🐹🐹🐹🐹🐹🐹🐹🐹", "e\u{301}234567", "e\u{301}2345678"]
	let links = InviteLinks(domain: "pal.app")
	let invites = ["0123456789abcdef0123456789abcdef", "a", "", "a b", "a%20b", "a/b", "a?b", "A_z-9", String(repeating: "a", count: 128), String(repeating: "a", count: 129), "é", "a&utm_source=x"]
	return [
		"emails": emails.map { [$0, or(cleanEmail($0))] },
		"codes": codes.map { [$0, or(cleanCode($0))] },
		"passwords": passwords.map { [$0, NewPassword.isAllowed($0), NewPassword.rule(for: $0)] },
		"invites": invites.map { code in
			let opened = links.link(for: code).flatMap(links.open)
			return [code, opened == .code(code)]
		},
		"levels": ShareLevel.allCases.map { [$0.rawValue, $0.title, $0.example(locale: Locale(identifier: "en_US")), or($0.note)] },
	]
}

private func rows(_ random: inout Seeded) -> [JSON] {
	history(&random, now: date(1_798_286_400_123), zone: zones[0], wholeSeconds: false) .map { entry in
		let encoder = JSONEncoder()
		encoder.outputFormatting = .sortedKeys
		return [short(entry), entry.id.uuidString.lowercased(), String(decoding: try! encoder.encode(ServerEntry(entry, owner: entry.id)), as: UTF8.self)]
	}
}

private func words() -> [String: JSON] {
	[
		"rules": HealthRule.all.map { rule in
			[
				"id": "\(rule.advice.id)", "topic": "\(rule.topic)", "urgency": rule.advice.urgency.rawValue,
				"messages": rule.advice.messages.map { [$0.logged, $0.says, $0.source.name, $0.source.topic, $0.source.url.absoluteString, or($0.symptom?.rawValue)] as [JSON] },
			] as [String: JSON]
		},
		"shapes": StoolShape.allCases.map { [$0.title, $0.pictureDescription] },
		"sizes": StoolSize.allCases.map { [$0.rawValue, $0.title] },
		"colors": StoolColor.allCases.map { [$0.rawValue, $0.title] },
		"causes": ColorCause.allCases.map(\.rawValue),
		"symptoms": Symptom.allCases.map { [$0.rawValue, $0.title] },
		"answers": [ColorQuestion.red, .black].map { $0.answers.map { "\($0)" } },
		"notAllowed": DisplayName.notAllowed,
	]
}

@main struct Generate {
	static func main() throws {
		var random = Seeded(state: 20_261_225)
		var logs: [JSON] = []
		for index in 0..<2500 {
			let zone = zones.randomElement(using: &random)!
			let now = Date(timeIntervalSince1970: Double(Int.random(in: 1_700_000_000...1_830_000_000, using: &random)))
			logs.append(question(history(&random, now: now, zone: zone, wholeSeconds: index % 2 == 0), now: now, zone: zone, &random))
		}
		for (now, zone) in [(1_798_286_400.0, zones[0]), (1_774_772_100, zones[1]), (1_793_509_200, zones[0])] {
			let now = Date(timeIntervalSince1970: now)
			for entries in edges(now: now, zone: zone, &random) { logs.append(question(entries, now: now, zone: zone, &random)) }
		}
		var exports: [JSON] = []
		var summaries: [JSON] = []
		for index in 0..<60 {
			let zone = zones[index % zones.count]
			let entries = history(&random, now: date(1_798_286_400_000), zone: zone, wholeSeconds: false)
			exports.append([zone.identifier, entries.map(short), LogExport(entries: entries, timeZone: zone).csv])
			for entry in entries.prefix(12) {
				let answers = ColorQuestion(for: entry).map { question in question.answers.map { ["\($0)", short(entry.answering($0))] as [JSON] } } ?? []
				summaries.append([short(entry), entry.summary, entry.allowsMascot, answers])
			}
		}
		let badDays = ["2026-02-29", "2024-02-29", "2026-13-01", "2026-00-10", "2026-04-31", "", "abc", "2026-12-24"]
		let answers: [String: JSON] = [
			"words": words(), "logs": logs, "days": days(&random), "months": months(), "relative": relativeTexts(&random),
			"parsedDays": badDays.map { [$0, or(LocalDay($0)?.text)] },
			"friends": friendWords(&random), "names": names(&random), "typed": typed(&random),
			"exports": exports, "summaries": summaries, "rows": rows(&random),
		]
		let data = try JSONSerialization.data(withJSONObject: answers, options: [.sortedKeys, .withoutEscapingSlashes])
		FileHandle.standardOutput.write(data)
	}
}
