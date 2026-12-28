/** Works on plain http too, where browsers hide navigator.clipboard: a
 *  server on a home network usually has no certificate. */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const before = document.activeElement as HTMLElement | null;
  const box = document.createElement("textarea");
  box.value = text;
  box.style.position = "fixed";
  box.style.opacity = "0";
  // Outside an open dialog nothing can be focused.
  (before?.closest("dialog") ?? document.body).append(box);
  box.select();
  const copied = document.execCommand("copy");
  box.remove();
  before?.focus();
  if (!copied) throw new Error("Your browser didn't allow copying.");
}
