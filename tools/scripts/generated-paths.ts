export const OXFMT_CONFIG = '.oxfmtrc.json';

export interface PendingBacking {
  readonly file: string;
  readonly entry: string;
  readonly issue: number;
}

export const PENDING_BACKING: readonly PendingBacking[] = Object.freeze([
  { file: '.jscpd.json', entry: '**/*.generated.ts', issue: 2025 },
]);

// eslint-disable-next-line @typescript-eslint/require-await -- RED stub that GREEN replaces (#1481)
export async function checkGeneratedPaths(root: string): Promise<readonly string[]> {
  // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub that GREEN replaces (#1481)
  throw notImplemented(root);
}

// eslint-disable-next-line @typescript-eslint/require-await -- RED stub that GREEN replaces (#1481)
export async function writeOxfmtBlock(root: string): Promise<void> {
  // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub that GREEN replaces (#1481)
  throw notImplemented(root);
}

// eslint-disable-next-line @typescript-eslint/require-await -- RED stub that GREEN replaces (#1481)
export async function main(args: readonly string[], cwd: string): Promise<number> {
  // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub that GREEN replaces (#1481)
  throw notImplemented(args, cwd);
}
