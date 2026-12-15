# MCP client in Vite DevTools

Run these commands from the repository root with Node.js 24 and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm build
cd examples/vite-devtools
npm install --install-links --ignore-scripts --no-package-lock
npm run dev
```

Open the Vite URL and choose **MCP client** in the DevTools dock. Run **greet** under **Tools**, then open **Doctor** to check the tool and its response. The example uses an in-memory adapter. It makes no MCP requests and reads no credentials or project files.

The dev script builds the panel separately so it can load in an iframe without another dock. The plugin registers the panel only during development. To inspect your own server, replace the adapter in `panel/main.ts` with operations your app already authorizes.

The example installs the local build of `is-mcp-ok`. In another project, install the published package and Vue instead.
