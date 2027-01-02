import type { TrackerComment } from '@better-effect/zf-model';
export const said = (id: number, at: string, body: string): TrackerComment => ({
  id,
  createdAt: at,
  updatedAt: at,
  author: 'octo',
  trusted: true,
  body,
  url: `https://github.com/o/r/issues/1#issuecomment-${String(id)}`,
});
export const histories = Object.freeze({
  384: [
    '## Q516: Push?\nNever: person-acts',
    'ANSWER (Q516, owner): `wait:owner` stays until merged.',
  ],
  721: [
    'QUESTION\n## Q455: A\n## Q456: B\n## Q469: C',
    'SETTLED by DL-1: Q469 needs no reply. `wait:owner` is removed.',
    'CORRECTION: Q469 stays open',
  ],
  2811: [
    '## Q515: change?\nNever: weakens-a-check',
    'ANSWER (Q515, owner): A. `wait:owner` is removed.',
  ],
  1158: [
    '## Q12: change?',
    'SETTLED by DL-1: Q12 needs no reply. `wait:owner` is removed.',
    'READY FOR OWNER MERGE sha=abc',
  ],
});
