export const DEFAULT_BASE_REF = 'origin/main';

export function isRedScopePath(file: string): boolean {
  throw notImplemented(file);
}

export function main(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<number> {
  throw notImplemented(args, env, cwd);
}
