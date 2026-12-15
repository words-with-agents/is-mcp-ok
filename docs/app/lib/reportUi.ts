// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the console entry imports this module outside Nuxt
import { reactive } from "vue";

/** The key of whatever was copied last, for 1.5s, so its button can show a check. */
export const copied = reactive({ key: "" });
export const tip = reactive({ html: "", x: 0, y: 0, on: false });
function showTip(e: Pick<MouseEvent, "clientX" | "clientY">, html: string) {
  tip.html = html;
  tip.x = Math.min(e.clientX + 14, innerWidth - 250);
  tip.y = e.clientY + 16;
  tip.on = true;
}
export const hideTip = () => (tip.on = false);
/** Shows the tip under the element the event is on, for focus as well as hover. */
export function tipUnder(e: Event, html: string) {
  if (!(e.currentTarget instanceof Element)) return;
  const at = e.currentTarget.getBoundingClientRect();
  showTip({ clientX: at.left, clientY: at.bottom - 8 }, html);
}

export const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
