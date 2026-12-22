export const HARDENED_WORDS: readonly string[] = Object.freeze([
  '--no-replace-objects',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'gc.auto=0',
  '-c',
  'maintenance.auto=false',
  '-c',
  'submodule.recurse=false',
  '-c',
  'log.showSignature=false',
  '-c',
  'merge.verifySignatures=false',
]);

const PIN_WORD = Object.freeze(/^--(git-dir|work-tree)=/u);

function missingWords(args: readonly string[]): readonly string[] {
  const missing: string[] = [];
  for (const word of HARDENED_WORDS) {
    if (word === '-c') continue;
    if (!args.includes(word)) missing.push(...(word.startsWith('--') ? [word] : ['-c', word]));
  }
  return missing;
}

export function withHardenedWords(args: readonly string[]): readonly string[] {
  const first = args.findIndex((word) => !PIN_WORD.test(word));
  const at = first === -1 ? args.length : first;
  return [...args.slice(0, at), ...missingWords(args), ...args.slice(at)];
}
