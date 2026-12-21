import type { HarnessPlace, HarnessPlugin } from '../contract.ts';
import { ADD_DIR } from '../place.ts';

const MODEL = 'kit-model-1';
const SLOT = 'kit-slot-1';
const ROOT = '/kit/root';
const RUN = '/kit/run';
const SPACED = '/kit/dir with space';
const FROZEN = '/kit/run/frozen';
const QUOTED_KEY_SOURCE = '(?:\\{|, )("(?:[^"\\\\]|\\\\.)*")=';
const RELATIVE_ROOT = 'kit/relative-root';
const RELATIVE_FOLDER = 'relative/dir';
const CONFINING_WORDS: readonly string[] = Object.freeze([
  '--sandbox',
  '--add-dir',
  '--ask-for-approval',
]);

function commandOf(plugin: HarnessPlugin, place: HarnessPlace): readonly string[] {
  return plugin.session.startCommand({ model: MODEL, slot: SLOT, place });
}

function quotedKeysOf(word: string): readonly string[] {
  return [...word.matchAll(new RegExp(QUOTED_KEY_SOURCE, 'gu'))].map((match) =>
    String(JSON.parse(match[1] ?? '""')),
  );
}

function namesFolder(command: readonly string[], folder: string): boolean {
  return command.some((word) => word === folder || quotedKeysOf(word).includes(folder));
}

function makesWritable(command: readonly string[], folder: string): boolean {
  const rule = `${JSON.stringify(folder)}="write"`;
  return command.some(
    (word, at) => (word === folder && command[at - 1] === ADD_DIR) || word.includes(rule),
  );
}

function pathWords(command: readonly string[]): readonly string[] {
  return command.flatMap((word) => [
    ...(word.startsWith('/') ? [word] : []),
    ...quotedKeysOf(word).filter((key) => key.startsWith('/')),
  ]);
}

export function placeWordsCase(plugin: HarnessPlugin): string | undefined {
  const command = commandOf(plugin, {
    root: ROOT,
    writable: [RUN, SPACED],
    readOnly: [FROZEN],
    confine: true,
  });
  const allowed = [ROOT, RUN, SPACED, FROZEN];
  const stray = pathWords(command).find((word) => !allowed.includes(word));
  if (stray !== undefined) {
    return `the start command holds the path word ${JSON.stringify(stray)}, which is neither the root nor a writable folder`;
  }
  const joined = command.find(
    (word) => word !== SPACED && word.includes(SPACED) && !quotedKeysOf(word).includes(SPACED),
  );
  return joined === undefined
    ? undefined
    : `the start command joins the path ${JSON.stringify(SPACED)} into the word ${JSON.stringify(joined)}`;
}

export function placeSetCase(plugin: HarnessPlugin): string | undefined {
  if (plugin.session.sandbox !== 'writes-confined') return undefined;
  const wide = commandOf(plugin, {
    root: ROOT,
    writable: [RUN, SPACED],
    readOnly: [FROZEN],
    confine: true,
  });
  const missing = [RUN, SPACED].find((folder) => !namesFolder(wide, folder));
  if (missing !== undefined) {
    return `the start command does not name the writable folder ${JSON.stringify(missing)}`;
  }
  if (!namesFolder(wide, FROZEN)) {
    return `the start command does not name the read-only path ${JSON.stringify(FROZEN)}`;
  }
  if (makesWritable(wide, FROZEN)) {
    return `the start command makes the read-only path ${JSON.stringify(FROZEN)} writable`;
  }
  const narrow = commandOf(plugin, {
    root: ROOT,
    writable: [RUN],
    readOnly: [FROZEN],
    confine: true,
  });
  return narrow.join('\n') === wide.join('\n')
    ? 'the start command does not change when the writable set changes'
    : undefined;
}

export function placeEmptyCase(plugin: HarnessPlugin): string | undefined {
  const bare = pathWords(commandOf(plugin, { root: ROOT, writable: [], confine: true })).find(
    (word) => word !== ROOT,
  );
  if (bare !== undefined) {
    return `the start command holds the path word ${JSON.stringify(bare)} for an empty writable set, which is not the root`;
  }
  const relative = commandOf(plugin, {
    root: RELATIVE_ROOT,
    writable: [RELATIVE_FOLDER],
    confine: true,
  }).find((word) => word === RELATIVE_ROOT || word === RELATIVE_FOLDER);
  return relative === undefined
    ? undefined
    : `the start command holds the relative path ${JSON.stringify(relative)}`;
}

export function placeOpenCase(plugin: HarnessPlugin): string | undefined {
  const writable = [RUN, SPACED];
  const open = commandOf(plugin, { root: ROOT, writable, readOnly: [FROZEN], confine: false });
  const word = CONFINING_WORDS.find((each) => open.includes(each));
  if (word !== undefined) {
    return `the start command holds the confining word ${word} for a place that is not confined`;
  }
  const folder = writable.find((each) => namesFolder(open, each));
  if (folder !== undefined) {
    return `the start command names the writable folder ${JSON.stringify(folder)} for a place that is not confined`;
  }
  if (namesFolder(open, FROZEN)) {
    return `the start command names the read-only path ${JSON.stringify(FROZEN)} for a place that is not confined`;
  }
  const confined = commandOf(plugin, { root: ROOT, writable, readOnly: [FROZEN], confine: true });
  if (confined.includes(ROOT) && !open.includes(ROOT)) {
    return 'the start command drops the root for a place that is not confined';
  }
  return plugin.session.sandbox === 'writes-confined' && confined.join('\n') === open.join('\n')
    ? 'the start command does not change when the place is not confined'
    : undefined;
}
