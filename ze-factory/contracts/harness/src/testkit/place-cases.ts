import type { HarnessPlace, HarnessPlugin } from '../contract.ts';

const MODEL = 'kit-model-1';
const SLOT = 'kit-slot-1';
const ROOT = '/kit/root';
const RUN = '/kit/run';
const SPACED = '/kit/dir with space';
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

function namesFolder(command: readonly string[], folder: string): boolean {
  const quoted = JSON.stringify(folder);
  return command.some((word) => word === folder || word.includes(quoted));
}

function pathWords(command: readonly string[]): readonly string[] {
  return command.filter((word) => word.startsWith('/'));
}

export function placeWordsCase(plugin: HarnessPlugin): string | undefined {
  const command = commandOf(plugin, { root: ROOT, writable: [RUN, SPACED], confine: true });
  const allowed = [ROOT, RUN, SPACED];
  const stray = pathWords(command).find((word) => !allowed.includes(word));
  if (stray !== undefined) {
    return `the start command holds the path word ${JSON.stringify(stray)}, which is neither the root nor a writable folder`;
  }
  const quoted = JSON.stringify(SPACED);
  const joined = command.find(
    (word) => word !== SPACED && word.includes(SPACED) && !word.includes(quoted),
  );
  return joined === undefined
    ? undefined
    : `the start command joins the path ${JSON.stringify(SPACED)} into the word ${JSON.stringify(joined)}`;
}

export function placeSetCase(plugin: HarnessPlugin): string | undefined {
  if (plugin.session.sandbox !== 'writes-confined') return undefined;
  const wide = commandOf(plugin, { root: ROOT, writable: [RUN, SPACED], confine: true });
  const missing = [RUN, SPACED].find((folder) => !namesFolder(wide, folder));
  if (missing !== undefined) {
    return `the start command does not name the writable folder ${JSON.stringify(missing)}`;
  }
  const narrow = commandOf(plugin, { root: ROOT, writable: [RUN], confine: true });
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
  const open = commandOf(plugin, { root: ROOT, writable, confine: false });
  const word = CONFINING_WORDS.find((each) => open.includes(each));
  if (word !== undefined) {
    return `the start command holds the confining word ${word} for a place that is not confined`;
  }
  const folder = writable.find((each) => namesFolder(open, each));
  if (folder !== undefined) {
    return `the start command names the writable folder ${JSON.stringify(folder)} for a place that is not confined`;
  }
  const confined = commandOf(plugin, { root: ROOT, writable, confine: true });
  if (confined.includes(ROOT) && !open.includes(ROOT)) {
    return 'the start command drops the root for a place that is not confined';
  }
  return plugin.session.sandbox === 'writes-confined' && confined.join('\n') === open.join('\n')
    ? 'the start command does not change when the place is not confined'
    : undefined;
}
