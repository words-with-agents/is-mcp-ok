import { vi } from "vite-plus/test";

export const mode = { value: "light", preference: "light" };
vi.stubGlobal("useColorMode", () => mode);

// `vi.waitFor` gives up after one second whatever the test's limit is (see ../vitest.config.ts), so a wait that
// names no limit gets most of the test's.
const waitFor = vi.waitFor;
vi.waitFor = (callback, options = 25_000) => waitFor(callback, options);
