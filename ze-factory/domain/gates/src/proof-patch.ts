import { secretShapeIn } from '@better-effect/zf-model';

export const PROOF_PATCH_LIMIT = 200_000;
const PART_START: Readonly<RegExp> = Object.freeze(/^(?=diff --git )/mu);
const PART_NAMES: Readonly<RegExp> = Object.freeze(/^diff --git a\/(\S+) b\/(\S+)$/u);
const HEAD_NAME: Readonly<RegExp> = Object.freeze(
  /^(?:rename from |rename to |copy from |copy to |--- a\/|\+\+\+ b\/)(.*?)\t?$/u,
);
const MODE: Readonly<RegExp> = Object.freeze(
  /^(?:new file mode|deleted file mode|old mode|new mode) (\d+)$/u,
);
const FILE_MODES: readonly string[] = Object.freeze(['100644', '100755']);
const BINARY: Readonly<RegExp> = Object.freeze(/^(?:GIT binary patch|Binary files .* differ)$/mu);
const FILE_NAME: Readonly<RegExp> = Object.freeze(/^[\w@+.,()[\]{}$#=~-]+$/u);
const SECRET_FOLDERS: readonly string[] = Object.freeze([
  '.git',
  '.ssh',
  '.aws',
  '.gnupg',
  'session-env',
]);
const SECRET_FILE: Readonly<RegExp> = Object.freeze(
  /^(?:\.env.*|.*\.(?:pem|key|p12|pfx|jks)|[._]netrc|\.npmrc|\.pypirc|hosts\.yml|credentials(?:\.json)?|id_(?:rsa|dsa|ecdsa|ed25519).*)$/iu,
);

export interface PatchPart {
  readonly file: string;
  readonly text: string;
}

export type PatchRead =
  | { readonly kind: 'parts'; readonly parts: readonly PatchPart[] }
  | { readonly kind: 'refused'; readonly why: string };

function pathFault(file: string): string | undefined {
  const words = file.split('/');
  if (words.some((word) => word === '' || word === '.' || word === '..')) {
    return `the patch names a path outside the worktree: ${file}`;
  }
  if (!words.every((word) => FILE_NAME.test(word))) {
    return 'the patch names a path that the runner cannot read';
  }
  const folders = words.map((word) => word.toLowerCase());
  return SECRET_FOLDERS.some((name) => folders.includes(name)) ||
    SECRET_FILE.test(words.at(-1) ?? '')
    ? `the patch names a file of credentials: ${file}`
    : undefined;
}

function partFault(names: readonly string[], head: readonly string[]): string | undefined {
  const named = head.flatMap((line) => HEAD_NAME.exec(line)?.[1] ?? []);
  const fault = [...names, ...named].map(pathFault).find((why) => why !== undefined);
  if (fault !== undefined) return fault;
  if (named.some((name) => !names.includes(name))) {
    return 'the patch names two files in one part';
  }
  const modes = head.flatMap((line) => MODE.exec(line)?.[1] ?? []);
  return modes.every((mode) => FILE_MODES.includes(mode))
    ? undefined
    : 'the patch holds a link or a submodule';
}

function partOf(text: string): PatchPart | string {
  const lines = text.split(/\r?\n/u);
  const [, from, to] = PART_NAMES.exec(lines[0] ?? '') ?? [];
  if (from === undefined || to === undefined) {
    return 'the patch names a path that the runner cannot read';
  }
  const body = lines.findIndex((line) => line.startsWith('@@'));
  const head = body === -1 ? lines : lines.slice(0, body);
  return partFault([from, to], head) ?? { file: to, text };
}

export function readPatch(patch: string): PatchRead {
  const refused = (why: string): PatchRead => ({ kind: 'refused', why });
  if (new TextEncoder().encode(patch).length > PROOF_PATCH_LIMIT) {
    return refused(`the patch is larger than ${String(PROOF_PATCH_LIMIT)} bytes`);
  }
  if (patch.includes('\0') || BINARY.test(patch)) return refused('the patch holds a binary file');
  const [first = '', ...rest] = patch.split(PART_START);
  const texts = first.startsWith('diff --git ') ? [first, ...rest] : rest;
  if (texts.length === 0) return refused('the patch has no `diff --git` line');
  const parts: PatchPart[] = [];
  for (const text of texts) {
    const part = partOf(text);
    if (typeof part === 'string') return refused(part);
    parts.push(part);
  }
  return { kind: 'parts', parts };
}

export interface SafePatch {
  readonly patch: string;
  readonly files: readonly string[];
  readonly left: readonly string[];
}

export function safePatchOf(
  patch: string,
  rules: { readonly wanted: (file: string) => boolean; readonly homes: readonly string[] },
): SafePatch | { readonly why: string } {
  const shape = secretShapeIn(patch);
  if (shape !== undefined) return { why: `the patch holds ${shape}` };
  if (rules.homes.some((home) => patch.includes(home))) {
    return { why: 'the patch holds a home folder of this machine' };
  }
  const read = readPatch(patch);
  if (read.kind === 'refused') return { why: read.why };
  const kept = read.parts.filter(({ file }) => rules.wanted(file));
  if (kept.length === 0) return { why: 'the patch changes no file of the plan and no test file' };
  const files = [...new Set(kept.map(({ file }) => file))];
  const left = new Set(read.parts.map(({ file }) => file).filter((file) => !files.includes(file)));
  return { patch: kept.map(({ text }) => text).join(''), files, left: [...left] };
}
