export const DEFAULT_BASE_REF = 'origin/main';

export function isRedScopePath(file: string): boolean {
  return Boolean(notImplemented(file));
}

export async function main(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<number> {
  return Promise.reject(notImplemented(args, env, cwd));
}
