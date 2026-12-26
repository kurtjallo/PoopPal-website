#!/bin/sh
# Starts a complete Supabase on this computer for the browser tests, and keeps it open until Ctrl+C.
# Needs Docker, Deno, and Node.js. Run: tests/app/stack.sh <folder of the PoopPal repository>
# The app's own script does the work. It uses the real database, login service, and functions. Only Google, Apple, and
# Cloudflare are fake, and every email stays here. Nothing here can reach the real project.
set -eu
here=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT TERM
# The privacy checks read the words of the consent page in the app.
cp -R "$1/supabase" "$1/PoopPal" "$work"
cd "$work"

# The tests sign up many people from one address in a few minutes.
for limit in email_sent sign_in_sign_ups token_verifications; do
	grep -q "^$limit = " supabase/config.toml
	sed -i.old -e "s/^$limit = .*/$limit = 1000/" supabase/config.toml
done
sed -i.old -e 's/^\[auth\.rate_limit\]$/&\ntoken_refresh = 1000/' supabase/config.toml
# A browser asks Google for an ID token alone. Google then leaves out the claim that ties it to an access token.
sed -i.old -e 's/otherKey = false, age = 0 }/otherKey = false, age = 0, alone = false }/' \
	-e 's/at_hash: encode(hash.slice(0, 16)),/...(alone ? {} : { at_hash: encode(hash.slice(0, 16)) }),/' supabase/tests/local/fake-apple.js
grep -q 'alone ? {}' supabase/tests/local/fake-apple.js

# The script starts Xcode's tests when everything runs. Here, this waits in their place and says where the parts are.
mkdir -p bin "$here/.cache"
cat > bin/xcodebuild <<END
#!/bin/sh
printf '{"url":"%s","key":"%s","google":"%s","control":"%s"}\n' "\$TEST_RUNNER_LOCAL_STACK_URL" "\$TEST_RUNNER_LOCAL_STACK_KEY" \
	"\$TEST_RUNNER_LOCAL_STACK_APPLE" "\$TEST_RUNNER_LOCAL_STACK_CONTROL" > "$here/.cache/stack.json"
echo "Ready. In another window, run: npm run test:browser"
trap 'rm -f "$here/.cache/stack.json"; exit 0' INT TERM
while :; do sleep 1; done
END
chmod +x bin/xcodebuild
PATH="$work/bin:$PATH" deno run -A supabase/tests/local-stack.mjs
