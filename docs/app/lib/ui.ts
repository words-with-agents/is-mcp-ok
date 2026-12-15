import { toast } from "@ui-sdk/vue/toast";
import { useClipboard, useTimeoutFn } from "@vueuse/core";
import { copied } from "./reportUi";
export { copied, tip } from "./reportUi";

/** Copy confirmations are short, so their toast is too. */
const say = (text: string) => toast(text, { duration: 1800 });
// One clipboard and one timer for the whole page: every copy button shares `copied`.
// `legacy` copies through a hidden textarea where the Clipboard API is missing, as on a file:// page.
const clipboard = useClipboard({ legacy: true });
const forget = useTimeoutFn(() => (copied.key = ""), 1500, { immediate: false });
export function copy(text: string, said = "Copied", key = text) {
  void clipboard.copy(text);
  say(said);
  copied.key = key;
  forget.start();
}
