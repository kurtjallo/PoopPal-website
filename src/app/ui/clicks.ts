// Another website can put its own window over this one, and close it between the two clicks of a double click.
// The second click then lands here. So a button that shares or deletes something ignores a mouse that only just arrived.
let arrivedAt = 0;
let isHere = false;
const arrive = () => { arrivedAt = performance.now(); };
const page = document.documentElement;
addEventListener("focus", arrive);
page.addEventListener("pointerleave", () => { isHere = false; });
page.addEventListener("pointerenter", ({ pointerType }) => {
	// A finger arrives with every tap. And some browsers say this again when the thing under the mouse goes away.
	if (pointerType === "touch" || isHere) return;
	isHere = true;
	arrive();
});

/** A click from the keyboard has no `detail`. */
export const isOnPurpose = ({ detail }: MouseEvent): boolean => detail === 0 || performance.now() - arrivedAt > 500;
export const onPurpose = (action: () => void) => (event: MouseEvent): void => { if (isOnPurpose(event)) action(); };
