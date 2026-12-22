import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { causeOf, NamedError, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
import { attempt } from './airlocks/attempt.ts';
import { majorOf } from './deps.ts';
import { isMissingPath } from './node-support.ts';
import type { Ports } from './ports.ts';
import { bridgeText } from './templates/effect-bridge.ts';
import type { ProjectInfo } from './types.ts';

export type BridgeMajor = 3 | 4;

export interface BridgeRequest {
  readonly major: number;
  readonly file?: string;
}

export interface GeneratedBridge {
  readonly major: BridgeMajor;
  readonly path: string;
  readonly status: 'written' | 'present';
}

export const DEFAULT_BRIDGE_FILE = 'src/migrated/effect-bridge.ts';

export class BridgeMajorError extends NamedError('BridgeMajorError')<{
  readonly message: string;
}> {}

export class BridgeFileError extends NamedError('BridgeFileError')<{
  readonly message: string;
}> {}

type Realpath = (path: string) => Promise<string>;

const DECLARING_FIELDS = Object.freeze([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const);

function isBridgeMajor(major: unknown): major is BridgeMajor {
  return major === 3 || major === 4;
}

export const bridgeMajorOf: (
  manifest: Readonly<Record<string, unknown>>,
) => BridgeMajor | undefined = (manifest) => {
  for (const field of DECLARING_FIELDS) {
    const holder = manifest[field];
    const spec = isRecord(holder) ? holder['effect'] : undefined;
    if (typeof spec === 'string') {
      const major = majorOf(spec);
      return isBridgeMajor(major) ? major : undefined;
    }
  }
  return undefined;
};

function outsideTheProject(file: unknown): never {
  return panic(
    new BridgeFileError({ message: `file must resolve inside the project: ${String(file)}` }),
  );
}

function isInside(root: string, target: string): boolean {
  const path = relative(root, target);
  return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function requestedFile(requested: unknown): string {
  const file = requested === undefined ? DEFAULT_BRIDGE_FILE : requested;
  return typeof file === 'string' && !isAbsolute(file) ? file : outsideTheProject(file);
}

function targetOf(cwd: string, file: string): string {
  const target = resolve(cwd, file);
  return isInside(cwd, target) ? target : outsideTheProject(file);
}

const canonicalPath = (
  realpath: Realpath,
  path: string,
  missing: readonly string[] = [],
): Op<string | undefined> =>
  op('canonicalPath')(async (ctx): Promise<string | undefined> => {
    const found = await attempt(async () => realpath(path));
    if (found.kind === 'ok') return join(found.value, ...missing);
    const parent = dirname(path);
    return isMissingPath(causeOf(found)) && parent !== path
      ? ctx.use(canonicalPath(realpath, parent, [basename(path), ...missing]))
      : undefined;
  });

const requireInside = (
  realpath: Realpath | undefined,
  cwd: string,
  target: string,
  file: string,
): Op<void> =>
  op('requireInside')(async (ctx): Promise<void> => {
    if (realpath === undefined) return outsideTheProject(file);
    const root = await ctx.use(canonicalPath(realpath, cwd));
    const resolved = await ctx.use(canonicalPath(realpath, target));
    if (root === undefined || resolved === undefined || !isInside(root, resolved)) {
      return outsideTheProject(file);
    }
  });

export const generateBridge: (
  project: ProjectInfo,
  request: BridgeRequest,
  ports: Ports,
) => Op<GeneratedBridge> = (project, request, ports) =>
  op('generateBridge')(async (ctx): Promise<GeneratedBridge> => {
    const { cwd, importStyle, extension } = project;
    const { major, file: requested } = request;
    const { fs } = ports;
    const { realpath } = fs;
    if (!isBridgeMajor(major)) {
      return panic(
        new BridgeMajorError({
          message: `supported majors are 3 and 4; received ${String(major)}`,
        }),
      );
    }
    const file = requestedFile(requested);
    const target = targetOf(cwd, file);
    await ctx.use(requireInside(realpath, cwd, target, file));
    if (await fs.exists(target)) return { major, path: file, status: 'present' };
    await fs.writeText(target, bridgeText(major, { importStyle, extension }));
    return { major, path: file, status: 'written' };
  });
