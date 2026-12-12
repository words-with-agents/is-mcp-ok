/** `value` as one shell word, so a pasted URL can't break the command it's printed in. */
function shellWord(value: string): string {
  return /^[\w@%+=:,./~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
  The same check on the user's machine, which reads private servers and fits CI. `auth` says how it gets past a 401:
  `login` signs in through the browser, `token` sends the user's token from `TOKEN`.
*/
export function localCommand(url: string, auth?: "login" | "token"): string {
  // Without a version, npx picks the unbuilt checkout when run from the project directory.
  const command = `npx is-mcp-ok@latest ${shellWord(url)}`;
  if (auth === "login") return `${command} --login`;
  if (auth === "token") return `${command} --header "Authorization: Bearer $TOKEN"`;
  return command;
}
