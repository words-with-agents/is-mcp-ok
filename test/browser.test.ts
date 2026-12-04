import { EventEmitter } from "node:events";
import { beforeEach, expect, test, vi } from "vite-plus/test";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn }));

import { openBrowser } from "../src/cli/browser.ts";

const url = "https://auth.example.com/%PATH%/authorize?a=1&b=%USERNAME%";

beforeEach(() => {
  spawn.mockReset();
  spawn.mockReturnValue(Object.assign(new EventEmitter(), { unref: vi.fn() }));
});

test.each([
  ["win32", "rundll32", ["url.dll,FileProtocolHandler", url]],
  ["darwin", "open", [url]],
  ["linux", "xdg-open", [url]],
] as const)(
  "%s opens the URL with %s, passed literally and without a shell",
  (platform, command, args) => {
    openBrowser(url, platform);
    expect(spawn).toHaveBeenCalledWith(command, args, {
      detached: true,
      stdio: "ignore",
      shell: false,
    });
  },
);
