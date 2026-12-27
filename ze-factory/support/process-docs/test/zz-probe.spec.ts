import { describe, expect, it } from '@rstest/core';
import {
  emptyDoProblems,
  flowTagProblems,
  tableProblems,
  titleProblems,
} from '../src/form-checks.ts';

const doOf = (body: string): string => `# W\n\n<do>\n\n${body}\n\n</do>\n`;
const all = (text: string): readonly string[] => [
  ...titleProblems('f', text),
  ...tableProblems('f', text),
  ...flowTagProblems('f', text),
];

describe('probe of the round 2 finding', () => {
  it('an indented example is no step', () => {
    for (const body of ['    - Example', '    1. Example', '\t- Example']) {
      expect(emptyDoProblems('f', doOf(body))).toStrictEqual(['f: the do section has no step']);
    }
  });

  it('an indented example is no table and no tag', () => {
    for (const body of [
      '    | a | b |\n    | - | - |',
      '    a | b\n    - | -',
      '    <when>\n    </when>',
      '    <do>\n    </do>',
      '    <then>\n    </then>',
    ]) {
      expect(all(`# T\n\n${body}\n`)).toStrictEqual([]);
    }
    expect(all(`# T\n\n    | a | b |\n${'\n'.repeat(10)}| c | d |\n`)).toStrictEqual([
      'f:14 is a table row',
    ]);
  });

  it('an indented delimiter and an inline span open no fence', () => {
    for (const opener of ['    ```', '    ````', '    ~~~', '    ~~~~', '```sample```']) {
      expect(
        all(`# Topic\n\n${opener}\n\n# Actual\n\n| A | B |\n| - | - |\n\n<then>\n- Go\n</then>\n`),
      ).toStrictEqual([
        'f:5 is a second title',
        'f:7 is a table row',
        'f: a knowledge file has then tags',
      ]);
    }
  });

  it('an indented delimiter closes no fence', () => {
    const text = [
      '# T',
      '',
      '```',
      '    ```',
      '# Example',
      '',
      '| a | b |',
      '',
      '',
      '',
      '',
      '',
      '```',
      '',
      '# Real',
      '',
      '| c | d |',
    ].join('\n');
    expect(all(text)).toStrictEqual(['f:15 is a second title', 'f:17 is a table row']);
  });

  it('a list keeps its indentation', () => {
    for (const body of ['  - Work', '  1. Work', '- \n\n    - Work', '- ```sh\n  run\n  ```']) {
      expect(emptyDoProblems('f', doOf(body))).toStrictEqual([]);
    }
    expect(all('# A\n\n1. Do:\n\n    ```sh\n    # c\n    ```\n\n# B\n')).toStrictEqual([
      'f:9 is a second title',
    ]);
    expect(all('# A\n\n- ```sh\n  # c\n  ```\n\n# B\n')).toStrictEqual(['f:7 is a second title']);
    expect(all('# A\n\n- a\n  - b\n\n    ```\n    # c\n    ```\n\n# B\n')).toStrictEqual([
      'f:10 is a second title',
    ]);
  });
});
