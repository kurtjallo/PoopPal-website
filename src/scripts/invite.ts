// The invite code stays after "#", so it never reaches the web server.
// It goes into the links of the two buttons and nowhere else: do not log, store, or send it.
const choices = document.getElementById("choices")!;
const browser = document.getElementById("browser") as HTMLAnchorElement;
const button = document.getElementById("open") as HTMLAnchorElement;
const missing = document.getElementById("missing")!;

function showInvite() {
	const code = location.hash.slice(1);
	const usable = /^[A-Za-z0-9_-]{1,128}$/.test(code);
	if (usable) {
		browser.href = `/app/#/invite/${code}`;
		// Safari keeps a tap on an https link to this same site in the browser,
		// so the button needs the app's own link type.
		button.href = `com.kurtjallo.pooppal://i/#${code}`;
	} else for (const link of [browser, button]) link.removeAttribute("href");
	choices.hidden = !usable;
	missing.hidden = usable;
}

showInvite();
addEventListener("hashchange", showInvite);
