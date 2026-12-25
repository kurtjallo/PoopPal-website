// The invite code stays after "#", so it never reaches the web server.
// It goes into the button link and nowhere else: do not log, store, or send it.
const button = document.getElementById("open") as HTMLAnchorElement;
const missing = document.getElementById("missing")!;

function showInvite() {
	const code = location.hash.slice(1);
	const usable = /^[A-Za-z0-9_-]{1,128}$/.test(code);
	// Safari keeps a tap on an https link to this same site in the browser,
	// so the button needs the app's own link type.
	if (usable) button.href = `com.kurtjallo.pooppal://i/#${code}`;
	else button.removeAttribute("href");
	button.hidden = !usable;
	missing.hidden = usable;
}

showInvite();
addEventListener("hashchange", showInvite);
