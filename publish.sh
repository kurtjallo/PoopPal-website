#!/bin/sh
# Builds the site, runs every check, asks, and then puts the site online. See README.md.
set -eu
cd "$(dirname "$0")"
port=${PORT:-8788}
# The version that package-lock.json names, because it runs with your Cloudflare login.
wrangler() { node_modules/.bin/wrangler "$@"; }

# Everything below uses a private copy, so a build or an edit in the meantime cannot change what goes online.
work=$(mktemp -d)
server=
clean_up() {
	if [ -n "$server" ]; then
		# Wrangler starts the real server as a child, so stop the children first.
		for child in $(pgrep -P "$server" || true); do pkill -P "$child" || true; kill "$child" 2>/dev/null || true; done
		kill "$server" 2>/dev/null || true
		server=
	fi
}
trap 'clean_up; rm -rf "$work"' EXIT
trap 'exit 130' INT TERM
cp -R settings.txt package.json astro.config.ts tsconfig.json build.ts check.ts src public "$work"
ln -s "$PWD/node_modules" "$work/node_modules"

if [ ! -d node_modules ]; then npm ci; fi
node "$work/build.ts"
node --test tests/*.test.mjs
domain=$(node "$work/src/settings.ts" DOMAIN)
project=$(node "$work/src/settings.ts" PAGES_PROJECT)

# Cloudflare's own local server uses the same rules for headers and paths as the real one.
echo "Checking the built site on this computer"
if curl -s -o /dev/null "http://127.0.0.1:$port/"; then
	echo "Something else uses port $port. Stop it, and then try again." >&2
	exit 1
fi
log=$work/server.log
wrangler pages dev "$work/dist" --ip 127.0.0.1 --port "$port" >"$log" 2>&1 &
server=$!
tries=0
until curl -s -o /dev/null "http://127.0.0.1:$port/"; do
	tries=$((tries + 1))
	if [ "$tries" -ge 60 ] || ! kill -0 "$server" 2>/dev/null; then
		cat "$log" >&2
		echo "The local server did not start." >&2
		exit 1
	fi
	sleep 1
done
node "$work/check.ts" "http://127.0.0.1:$port"
clean_up

cat <<END

Ready to publish
  Cloudflare Pages project: $project
  Domain:                   https://$domain
  Version:                  $(git rev-parse --short HEAD 2>/dev/null || echo unknown)$(test -z "$(git status --porcelain . 2>/dev/null)" || echo ", plus changes that are not committed")

This makes the site public. A lawyer must review the privacy policy first.
END
printf 'Type the domain to publish, or press Return to stop: '
read -r answer || answer=
if [ "$answer" != "$domain" ]; then
	echo "Nothing was published."
	exit 1
fi

# Without --branch, Wrangler uses the current Git branch, and the real site would not change.
wrangler pages deploy "$work/dist" --project-name "$project" --branch main --commit-dirty=true

echo "Checking https://$domain"
for wait in 5 10 20 0; do
	if result=$(node "$work/check.ts" "https://$domain" 2>&1); then
		echo "$result"
		echo "The app needs this line in Config/Local.xcconfig: INVITE_DOMAIN = $domain"
		exit 0
	fi
	sleep "$wait"
done
echo "$result" >&2
cat >&2 <<END
The files are uploaded, but https://$domain does not pass the checks.
A first release can take a few minutes. Your own domain must also be added to the project in the Cloudflare dashboard, and be active.
Then check again: npm run build && node check.ts https://$domain
END
exit 1
