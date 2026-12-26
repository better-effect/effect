const PULL_WORD: Readonly<RegExp> = Object.freeze(
  /(?:^|\s)(?:(?:is|type):(?:pr|merged|unmerged|draft|queued)|(?:head|base|review|merged):\S+)(?=\s|$)/iu,
);
const STATE_WORD: Readonly<RegExp> = Object.freeze(
  /(?:^|\s)-?(?:(?:is|state):(?:open|closed)|closed:\S+)(?=\s|$)/iu,
);
const SHAPE: readonly string[] = Object.freeze([
  '--limit',
  '20',
  '--json',
  'number,title,state,labels',
  '--jq',
  '.[]',
]);

export function searchArgsOf(repository: string, query: string): readonly string[] {
  const words = query.replaceAll(/"[^"]*"/gu, ' ');
  const pulls = PULL_WORD.test(words);
  const state = pulls || STATE_WORD.test(words) ? 'all' : 'open';
  return [
    pulls ? 'pr' : 'issue',
    'list',
    '-R',
    repository,
    '--state',
    state,
    '--search',
    `${query} in:title,body`,
    ...SHAPE,
  ];
}
