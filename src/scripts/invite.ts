// The invite code stays after "#", so it never reaches the web server.
// It goes to the two buttons and nowhere else: do not log or send it. The history of the browser keeps the address of this page.
const choices = document.getElementById("choices")!;
/** Only if the web app has accounts. */
const browser = document.getElementById("browser") as HTMLAnchorElement | null;
const button = document.getElementById("open") as HTMLAnchorElement;
const missing = document.getElementById("missing")!;

function showInvite() {
	const code = location.hash.slice(1);
	const usable = /^[A-Za-z0-9_-]{1,128}$/.test(code);
	if (usable) {
		if (browser) browser.href = `/app/#/invite/${code}`;
		// Safari keeps a tap on an https link to this same site in the browser,
		// so the button needs the app's own link type.
		button.href = `com.kurtjallo.pooppal://i/#${code}`;
	} else for (const link of [browser, button]) link?.removeAttribute("href");
	choices.hidden = !usable;
	missing.hidden = usable;
}

// Hands the code to the web app without a second address that has it. A new tab cannot read this, so it uses the link.
browser?.addEventListener("click", (event) => {
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	try {
		sessionStorage.setItem("pooppal.invite", location.hash.slice(1));
	} catch {
		return;
	}
	event.preventDefault();
	location.assign("/app/");
});

showInvite();
addEventListener("hashchange", showInvite);
