// Words that more than one screen uses, or that a test compares with the iPhone app.
import { problemOf } from "./account/server.ts";

export const doctorReminder = "PoopPal is a tracker. It does not give medical advice. Talk to a doctor before you make a medical decision.";
export const nameNotAllowed = "This name is not allowed, because it has a word that can offend people. Choose another name.";
export const onlyInThisBrowser = "Your log is only in this browser. If you clear the data of the browser or lose this device, you lose the log.";

/** Never shows the text of an error, because it can quote what the person typed. */
export function signInProblem(error: unknown, hasGoogle: boolean): string {
	switch (problemOf(error)) {
		case "nameNotAllowed": return nameNotAllowed;
		case "noConnection": return "There is no connection. Your log is safe in this browser. Try again later.";
		case "wrongEmailOrPassword": return `The email or the password is wrong.${hasGoogle ? " If you used Google before, go back and choose that." : ""}`;
		case "badEmail": return "This email address does not work. Check it, and then try again.";
		case "wrongCode": return "This code is wrong or too old. Use the code from the newest email, or send a new one.";
		case "weakPassword": return "This password is too easy to guess. Choose a different one.";
		case "passwordNotSaved": return "The app could not confirm that your password was saved. Go back, tap “Forgot password”, and choose it again.";
		case "robotCheckFailed": return "We could not check that you are a person. Check your connection, and then try again.";
		case "tooManyTries": return "There were too many tries. Wait a few minutes, and then try again.";
		default: return "Something went wrong. Your log is safe in this browser. Try again later.";
	}
}
