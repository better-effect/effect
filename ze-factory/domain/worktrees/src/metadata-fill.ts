import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, attemptGit } from '@better-effect/zf-model';
import type { GitPort, Ran } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { lockedPackages } from './lock-check.ts';
import { LOCKFILE } from './lockfile-repair.ts';
import { passedRan } from './prepare-ran.ts';
import { MAIN_REF } from './worktree-plan.ts';

export const METADATA_FILL_ARGS: readonly string[] = Object.freeze([
  'install',
  '--lockfile-only',
  '--ignore-scripts',
]);

export interface FillInput {
  readonly git: Pick<GitPort, 'showFile'>;
  readonly files: Pick<RunFiles, 'remove' | 'writeText'>;
  readonly privateDir: string;
  readonly run: (folder: string) => Op<Ran | undefined>;
}

const MISSING_CODE = 'ERR_PNPM_NO_OFFLINE_META';
const FILL_FOLDER = 'metadata-fill';
const MANIFEST_FILE = 'package.json';
// oxlint-disable-next-line @better-effect/no-repo-paths -- pnpm fixes this name, and the file is written to the private folder of the run
const WORKSPACE_FILE = 'pnpm-workspace.yaml';
const WORKSPACE_TEXT = 'autoInstallPeers: false\n';
const REGISTRY_KEY: Readonly<RegExp> = Object.freeze(/^(?:@[^@/]+\/)?[^@/]+@\d[^@/:]*$/u);

export function metadataMissing(ran: Ran): boolean {
  if (ran.kind !== 'ran' || ran.output.code === 0) return false;
  return `${ran.output.stdout}${ran.output.stderr}`.includes(MISSING_CODE);
}

export function fillManifest(packages: readonly string[]): string {
  const aliases = packages
    .filter((name) => REGISTRY_KEY.test(name))
    .map((name, at): readonly [string, string] => [`p${String(at)}`, `npm:${name}`]);
  return `${JSON.stringify({
    name: FILL_FOLDER,
    private: true,
    optionalDependencies: Object.fromEntries(aliases),
  })}\n`;
}

function mainPackages(lock: string): readonly string[] {
  const read = lockedPackages(lock);
  return read.kind === 'read' ? (read.documents.at(-1) ?? []) : [];
}

function placed(files: FillInput['files'], folder: string, manifest: string): Op<boolean> {
  return op('fill-metadata-folder')(async (ctx) => {
    const cleared = await ctx.use(attempt(files.remove(folder)));
    if (cleared.kind !== 'ok') return false;
    const listed = await ctx.use(attempt(files.writeText(`${folder}/${MANIFEST_FILE}`, manifest)));
    if (listed.kind !== 'ok') return false;
    const set = await ctx.use(
      attempt(files.writeText(`${folder}/${WORKSPACE_FILE}`, WORKSPACE_TEXT)),
    );
    return set.kind === 'ok';
  });
}

export function fillMetadata(input: FillInput): Op<boolean> {
  const folder = `${input.privateDir}/${FILL_FOLDER}`;
  return op('fill-metadata')(async (ctx) => {
    const lock = await ctx.use(attemptGit(input.git.showFile(MAIN_REF, LOCKFILE)));
    const packages = lock.ok ? mainPackages(lock.value ?? '') : [];
    if (packages.length === 0) return false;
    if (!(await ctx.use(placed(input.files, folder, fillManifest(packages))))) return false;
    const ran = await ctx.use(input.run(folder));
    return ran !== undefined && passedRan(ran);
  });
}
