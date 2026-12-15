import { createApp } from "vue";
import Panel from "./Panel.vue";
import "../assets/css/console.css";

async function mount() {
  const response = await fetch("./config.json", { redirect: "error" });
  if (!response.ok) throw new Error("Missing inspector configuration.");
  const { endpoint, base } = await response.json();
  createApp(Panel, { endpoint, base }).mount("#app");
}

mount().catch(() => {
  document.getElementById("app")!.textContent =
    "Could not load the MCP inspector. Reload Vite DevTools.";
});
