const SERVER_SCRIPT: string = Object.freeze(
  String.raw`(?:\S*/)?nx/(?:dist/)?src/daemon/server/start\.js`,
);

function escaped(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

export function isBuildDaemon(command: string, worktree: string): boolean {
  if (worktree === '') return false;
  const pattern = new RegExp(
    `(?:^|\\s)${escaped(worktree)}/node_modules/${SERVER_SCRIPT}(?:\\s|$)`,
    'u',
  );
  return pattern.test(command);
}
