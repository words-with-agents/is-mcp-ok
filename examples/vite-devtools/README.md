# MCP client in Vite DevTools

This vanilla Vite app serves a local Greeter MCP server at `/mcp`. The plugin opens the shared client in a DevTools iframe. The app does not need Vue or a separate panel build.

Run these commands from the repository root with Node.js 24 and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm build
cd examples/vite-devtools
npm install --install-links --ignore-scripts --no-package-lock
npm run dev
```

Open the Vite URL and authorize Vite DevTools. In the **MCP client** dock, choose **Tools**, select **greet**, enter your name and press **Run**. Open **Doctor** to check the tool and response. Switch back to **Tools** to see the same result. Try **welcome** under **Prompts**, **Style guide** under **Resources** and **Welcome guests** under **Skills**.

The example installs the local build of `is-mcp-ok`. For an app with its own server, install the published package and `@vitejs/devtools`. Remove `exampleServer` from the plugin list and set `endpoint` to your server's path on the same origin. Run `npm run build` to build the app without the inspector.
