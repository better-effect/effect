export const DEFAULT_BASE_REF = 'origin/main';

export function isRedScopePath(file: string): boolean {
  // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub; tools/scripts does not import the kernel yet (#1722)
  throw notImplemented(file);
}

export async function main(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<number> {
  return Promise.reject(notImplemented(args, env, cwd));
}
