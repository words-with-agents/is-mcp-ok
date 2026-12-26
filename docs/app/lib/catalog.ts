// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the catalog runs in standalone Vue hosts
import { computed, onBeforeUnmount, shallowReactive, shallowRef, watch } from "vue";
import { supports, type McpClientAdapter, type McpConnection, type McpListKind } from "./client";
import { mcpItemKey, type McpItem } from "./items";

export type CatalogKind = "tools" | "prompts" | "resources" | "skills";
export type CatalogLists = Partial<Record<McpListKind, McpItem[]>>;
export interface CatalogEntry {
  key: string;
  label: string;
  kind: CatalogKind;
  select(): void;
}
export function skillFiles(items: McpItem[]) {
  const groups = new Map<string, McpItem[]>();
  for (const item of items) {
    const name = mcpItemKey(item).split("/")[2];
    if (!name) continue;
    const files = groups.get(name) ?? [];
    files.push(item);
    groups.set(name, files);
  }
  return [...groups].map(([label, files]) => ({
    label,
    files,
    main: files.find((file) => mcpItemKey(file) === `skill://${label}/SKILL.md`) ?? files[0]!,
  }));
}

/** One catalog per mounted account. A broken source must not hide another source's entries. */
export function useCatalog(props: {
  client: McpClientAdapter;
  connection: McpConnection;
  known: Map<string, CatalogLists>;
}) {
  // Hosts can share one server object or URL between accounts, so the whole connection is the key.
  const account = JSON.stringify(props.connection);
  const remembered = props.known.get(account);
  const lists = shallowReactive<CatalogLists>({ ...remembered });
  let changed = false;
  // A new session can end up with the same fields, so comparing them at unmount is not enough.
  watch(
    () => props.connection,
    () => {
      changed = true;
    },
    { deep: true, flush: "sync" },
  );
  const errors = shallowReactive<Partial<Record<McpListKind, unknown>>>({});
  const requests = shallowReactive(new Map<McpListKind, AbortController>());
  const page = shallowRef<{ signal: AbortSignal; items: McpItem[] }>();
  // Tied to its request, so an error, an abort or a retry drops an incomplete list.
  const partial = computed(() =>
    !lists.tools && page.value && page.value.signal === requests.get("tools")?.signal
      ? page.value.items
      : undefined,
  );
  // A refresh that lands replaces the array. One that fails leaves the remembered list stale.
  const stale = (kind: McpListKind) => !!lists[kind] && lists[kind] === remembered?.[kind];
  // A host can build an equal connection on each render. A new array would emit the catalog again,
  // and a host that renders the catalog would then never stop rendering.
  // Vue 3.5.0 and 3.5.1 omit the previous computed value. Track each capability as a boolean.
  const capabilities = (["tools", "prompts", "resources"] as const).map((kind) => ({
    kind,
    available: computed(() => supports(props.connection, kind)),
  }));
  const kinds = computed(() =>
    capabilities.filter(({ available }) => available.value).map(({ kind }) => kind),
  );
  // Authentication can rotate a shared grant on any list request.
  let pending = Promise.resolve();
  function load(kind: McpListKind) {
    requests.get(kind)?.abort();
    const controller = new AbortController();
    requests.set(kind, controller);
    delete errors[kind];
    const { signal } = controller;
    pending = pending.then(async () => {
      try {
        signal.throwIfAborted();
        const items = await props.client.list(
          { id: props.connection.id, kind },
          signal,
          kind === "tools"
            ? (items) => {
                // A failed request can still report a page while its retry shows its own.
                if (!signal.aborted && requests.get(kind) === controller)
                  page.value = { signal, items };
              }
            : undefined,
        );
        if (signal.aborted) return;
        // An unchanged item stays the same object, so the open one is not reset under the reader.
        const prior = new Map(
          stale(kind) ? lists[kind]!.map((item) => [JSON.stringify(item), item]) : [],
        );
        lists[kind] = prior.size
          ? items.map((item) => prior.get(JSON.stringify(item)) ?? item)
          : items;
      } catch (error) {
        if (!signal.aborted) errors[kind] = error;
      } finally {
        if (!signal.aborted) requests.delete(kind);
      }
    });
  }
  const sources = computed((): McpListKind[] =>
    kinds.value.includes("resources") ? [...kinds.value, "resource-templates"] : kinds.value,
  );
  watch(
    sources,
    (next, prior) => {
      for (const kind of prior ?? []) {
        if (next.includes(kind)) continue;
        requests.get(kind)?.abort();
        requests.delete(kind);
        delete lists[kind];
        delete errors[kind];
      }
      for (const kind of next) if (!prior?.includes(kind)) load(kind);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    requests.forEach((request) => request.abort());
    if (Object.keys(errors).length) props.known.delete(account);
    else if (!changed && !requests.size) props.known.set(account, lists);
  });
  const catalog = computed(() => {
    const resources = lists.resources ?? [];
    const skill = (item: McpItem) => mcpItemKey(item).startsWith("skill://");
    return {
      tools: lists.tools ?? partial.value ?? [],
      prompts: lists.prompts ?? [],
      resources: [
        ...resources.filter((item) => !skill(item)),
        ...(lists["resource-templates"] ?? []),
      ],
      skills: resources.filter(skill),
    };
  });
  const groups = computed(() =>
    (["prompts", "skills", "resources", "tools"] as const)
      .filter((kind) => kinds.value.includes(kind === "skills" ? "resources" : kind))
      .map((kind) => ({ kind, items: catalog.value[kind] })),
  );
  const isResourceTemplate = (item: McpItem) =>
    lists["resource-templates"]?.includes(item) ?? false;
  return { catalog, partial, stale, groups, errors, requests, load, sources, isResourceTemplate };
}
