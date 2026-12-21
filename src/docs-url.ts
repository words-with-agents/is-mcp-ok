/** Where a Diagnostic Code is documented. */
export function mcpDocsUrl(code: string): string {
  return `https://ismcpok.dev/docs/reference/mcp#${code.toLowerCase()}`;
}
