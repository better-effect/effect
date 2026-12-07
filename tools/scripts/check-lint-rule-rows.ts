export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

export interface ConfigSources {
  readonly eslint: (cwd: string) => Promise<readonly unknown[]>;
  readonly rslint: (cwd: string) => Promise<unknown>;
  readonly oxlintConfig: (cwd: string) => Promise<string>;
  readonly oxlintRules: (cwd: string) => Promise<string>;
  readonly rowIds: (cwd: string) => Promise<readonly string[]>;
}

export async function main(
  args: readonly string[],
  cwd: string,
  sources?: ConfigSources,
): Promise<number> {
  notImplemented(args, cwd, sources);
  return await Promise.resolve(EXIT_ERROR);
}
