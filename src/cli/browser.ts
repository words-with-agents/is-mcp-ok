import { spawn } from "node:child_process";

/**
 * The program and arguments that open `url` in the default browser, run without a shell:
 * `cmd /c start` would expand %NAME% inside a URL the server's metadata chose.
 */
function browserOpener(url: string, platform: NodeJS.Platform): [string, string[]] {
  if (platform === "darwin") return ["open", [url]];
  if (platform === "win32") return ["rundll32", ["url.dll,FileProtocolHandler", url]];
  return ["xdg-open", [url]];
}

export function openBrowser(url: string, platform: NodeJS.Platform = process.platform): void {
  const [command, args] = browserOpener(url, platform);
  // A missing opener is fine: the URL is already on stderr.
  const child = spawn(command, args, { detached: true, stdio: "ignore", shell: false });
  child.on("error", () => {});
  child.unref();
}
