export function tokenOf(made: {
  readonly dev: number | bigint;
  readonly ino: number | bigint;
}): string {
  return `${String(made.dev)}:${String(made.ino)}`;
}
