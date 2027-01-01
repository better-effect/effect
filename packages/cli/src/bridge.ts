import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { causeOf, NamedError, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorCode, isRecord } from '@better-effect/kernel/guards';
import { majorOf } from './deps.ts';
import { isMissingPath } from './node-support.ts';
import type { Fs, Ports } from './ports.ts';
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

interface Lookup {
  readonly realpath: (path: string) => Promise<string>;
  readonly isAbsent: (path: string) => Promise<boolean>;
}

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

interface NewFile {
  readonly fs: Fs;
  readonly createText: NonNullable<Fs['createText']>;
  readonly path: string;
  readonly text: string;
}

interface Refusal {
  readonly cause: unknown;
}

export const refusalOfCreate = ({ fs, createText, path, text }: NewFile): Op<Refusal | undefined> =>
  op('refusalOfCreate')(async (ctx): Promise<Refusal | undefined> => {
    const created = await ctx.use(
      settle(op('createNewFile')(async () => createText.call(fs, path, text))),
    );
    if (created.kind === 'aborted') return panic(created.reason);
    return created.kind === 'ok' ? undefined : { cause: causeOf(created) };
  });

function lookupOf(fs: Fs): Lookup | undefined {
  const { realpath, entryExists } = fs;
  if (realpath === undefined) return undefined;
  return {
    realpath: async (path) => realpath.call(fs, path),
    isAbsent: async (path) => entryExists !== undefined && !(await entryExists.call(fs, path)),
  };
}

const canonicalPath = (
  lookup: Lookup,
  path: string,
  missing: readonly string[] = [],
): Op<string | undefined> =>
  op('canonicalPath')(async (ctx): Promise<string | undefined> => {
    const found = await ctx.use(settle(op('realPathOf')(async () => lookup.realpath(path))));
    if (found.kind === 'aborted') return panic(found.reason);
    if (found.kind === 'ok') return join(found.value, ...missing);
    const parent = dirname(path);
    if (!isMissingPath(causeOf(found)) || parent === path) return undefined;
    const absent = await ctx.use(settle(op('isAbsent')(async () => lookup.isAbsent(path))));
    if (absent.kind === 'aborted') return panic(absent.reason);
    return absent.kind === 'ok' && absent.value
      ? ctx.use(canonicalPath(lookup, parent, [basename(path), ...missing]))
      : undefined;
  });

const requireInside = (
  lookup: Lookup | undefined,
  cwd: string,
  target: string,
  file: string,
): Op<void> =>
  op('requireInside')(async (ctx): Promise<void> => {
    if (lookup === undefined) return outsideTheProject(file);
    const root = await ctx.use(canonicalPath(lookup, cwd));
    const resolved = await ctx.use(canonicalPath(lookup, target));
    if (root === undefined || resolved === undefined || !isInside(root, resolved)) {
      return outsideTheProject(file);
    }
  });

function withoutExclusiveCreate(file: string): never {
  return panic(
    new BridgeFileError({
      message: `cannot create ${file}: the file system port has no createText`,
    }),
  );
}

export const generateBridge: (
  project: ProjectInfo,
  request: BridgeRequest,
  ports: Ports,
) => Op<GeneratedBridge> = (project, request, ports) =>
  op('generateBridge')(async (ctx): Promise<GeneratedBridge> => {
    const { cwd, importStyle, extension } = project;
    const { major, file: requested } = request;
    const { fs } = ports;
    const lookup = lookupOf(fs);
    const { createText } = fs;
    if (!isBridgeMajor(major)) {
      return panic(
        new BridgeMajorError({
          message: `supported majors are 3 and 4; received ${String(major)}`,
        }),
      );
    }
    const file = requestedFile(requested);
    const target = targetOf(cwd, file);
    await ctx.use(requireInside(lookup, cwd, target, file));
    if (await fs.exists(target)) return { major, path: file, status: 'present' };
    if (createText === undefined) return withoutExclusiveCreate(file);
    const text = bridgeText(major, { importStyle, extension });
    const refusal = await ctx.use(refusalOfCreate({ fs, createText, path: target, text }));
    if (refusal === undefined) return { major, path: file, status: 'written' };
    const { cause } = refusal;
    if (errorCode(cause) !== 'EEXIST') return panic(cause);
    await ctx.use(requireInside(lookup, cwd, target, file));
    return (await fs.exists(target)) ? { major, path: file, status: 'present' } : panic(cause);
  });
