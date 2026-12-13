import { vi } from "vite-plus/test";

export const mode = { value: "light", preference: "light" };
vi.stubGlobal("useColorMode", () => mode);
