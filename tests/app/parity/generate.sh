#!/bin/sh
# Asks the real code of the iPhone app many questions, and writes its answers to answers.json.
# It also writes every text of the app to words.txt. A Mac with Xcode's tools is needed.
# Run it after the app changes a rule or a word: tests/app/parity/generate.sh <folder of the PoopPal repository>
set -eu
here=$(cd "$(dirname "$0")" && pwd)
app=$1/PoopPal
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# A few functions are in files that also hold screens. Only the functions are taken, so nothing here is a copy that can get old.
{
	echo 'import Foundation'
	sed -n '/^nonisolated extension/,/^}/p' "$app/Health/TellAnAdult.swift"
	sed -n '/^extension LogEntry/,$p' "$app/LogFlow/ResultPages.swift"
	sed -n '/^extension HealthCheck/,/^#Preview/p' "$app/Design/MascotView.swift" | sed '$d'
	sed -n '/^\/\/\/ Only finds typing/,/^private struct PasswordPage/p' "$app/Settings/EmailSignIn.swift" | sed '$d'
	sed -n '/^\/\/\/ A row of the `entries` table/,$p' "$app/Account/SupabaseServer.swift"
	sed -n '/^\/\/\/ The same rules as the server, which counts/,/^}/p' "$app/Account/Login.swift"
	sed -n '/^\/\/\/ A row of `friends_today/,$p' "$app/Friends/FriendServer.swift"
} > "$work/functions.swift"

xcrun --sdk macosx swiftc -O -swift-version 6 -default-isolation MainActor -parse-as-library -o "$work/generate" \
	"$here/generate.swift" "$work/functions.swift" \
	"$app/Model/LogEntry.swift" "$app/Model/LocalDay.swift" "$app/Design/DisplayNames.swift" \
	"$app/Health/HealthRules.swift" "$app/Health/HealthFacts.swift" "$app/Health/ColorQuestion.swift" "$app/Health/LogResult.swift" \
	"$app/Today/TodayCard.swift" "$app/History/HistoryCalendar.swift" "$app/Patterns/PatternsSummary.swift" "$app/Patterns/PatternsText.swift" \
	"$app/Friends/Friend.swift" "$app/Friends/InviteLink.swift" "$app/Account/DisplayName.swift" "$app/Settings/LogExport.swift"
TZ=America/New_York "$work/generate" -AppleLocale en_US -AppleLanguages '(en-US)' > "$work/answers.json"
mv "$work/answers.json" "$here/answers.json"
node "$here/words.mjs" "$app"
ls -l "$here/answers.json" | awk '{ print "Wrote answers.json,", $5, "bytes" }'
