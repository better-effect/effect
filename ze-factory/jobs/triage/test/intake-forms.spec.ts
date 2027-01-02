import { describe, expect, it } from '@rstest/core';
import { holdsCheckCommand, saysPersonBuilds } from '../src/intake-signs.ts';

const PLAIN: readonly string[] = Object.freeze([
  'A person builds this issue.',
  '- A person builds this issue.',
  '> * A person builds this issue.',
  '__The owner builds this!__',
  '## What\n\nA person builds this issue.',
  '## 🎯 `x`\n\nA person builds this issue.',
  '<!-- ai-sdlc-review:C059 -->\nA person builds this issue.',
  "We don't wait.\nA person builds this issue.",
  'Order of 27 Dec (DL-597). A person builds this issue.',
  '**Note.** A person builds this issue.',
  '- a\n- b\n\nA person builds this issue.',
  'A person builds this issue template.',
  '**A person builds this issue**. No role.',
  'A person builds this... No role.',
  'Old text:\nA person builds this issue.',
]);

const NOT_PLAIN_BEFORE: readonly string[] = Object.freeze([
  'Use `x`.\nA person builds this issue.',
  'Use `x`.\n\nA person builds this issue.',
  '1. a\n\nA person builds this issue.',
  '- a\n  b\nA person builds this issue.',
  '---\nA person builds this issue.',
  'See [x](y).\nA person builds this issue.',
  '- a\n  ~~~\n  b\n  ~~~\n\nA person builds this issue.',
  '1. a\n\n   ```\n   b\n   ```\nA person builds this issue.',
  '$$\nA person builds this issue.\n$$',
  '[x]: /u (t\nA person builds this issue.)',
  '<!-- a\nA person builds this issue.\n-->',
  '<div title="\n- A person builds this issue.\n">x</div>',
  '***\nA person builds this issue.',
  'Text <!-- one.\nA person builds this issue.\nLast. -->',
  '## a <!-- b\nA person builds this issue.\n-->',
  '####### a\nA person builds this issue.',
]);

const OTHER_START: readonly string[] = Object.freeze([
  '1. A person builds this issue.',
  '- - A person builds this issue.',
  '-     A person builds this issue.',
  ' A person builds this issue.',
  '\tA person builds this issue.',
  '27 Dec. A person builds this issue.',
  '+ A person builds this issue.',
  '***A person builds this issue.***',
  '- - 1. A person builds this issue.',
  '*     Note. A person builds this issue.',
  '> *     Note. A person builds this issue.',
  '* * Note. A person builds this issue.',
]);

const OTHER_END: readonly string[] = Object.freeze([
  'A person builds this issue?',
  '**A person builds this issue**?',
  'A person builds this issue, right?',
  "A person builds this issue's page.",
  'A person builds this issue’s page.',
  'A person builds this issue-template.',
  'A person builds this issue. Why?',
  'A person builds this issue... right?',
  'A person builds this!?',
  'A person builds this issue.md',
  'A person builds this issue–template.',
  'A person builds this_module.py now.',
  '**A person builds this** page.',
]);

const OTHER_SIGNS: readonly string[] = Object.freeze([
  "The mark is 'one line.\nA person builds this issue.'",
  "The mark is 'Old. A person builds this issue.'",
  'The mark is ‘one line.\nA person builds this issue.’',
  'See „eins.\nA person builds this issue.“',
  'Text 「one.\nA person builds this issue.」',
  '~~a\n\u00a0\nA person builds this issue.~~',
  '`a\n\u2003\nA person builds this issue.`',
  'The mark is \u02bbone line.\nA person builds this issue.\u02bc',
  '\u3164\nA person builds this issue.',
  'Работа.\nA person builds this issue.',
]);

const OPEN_SIGNS: readonly string[] = Object.freeze([
  "The mark is 'one line.\nA person builds this issue.\nLast.'",
  'The mark is ‘one line.\nA person builds this issue.\nLast.’',
  'See „eins.\nA person builds this issue.\nLast.“',
  'Text 「one.\nA person builds this issue.\nLast.」',
  'The mark is \u02bbone line.\nA person builds this issue.\nLast.\u02bc',
  'Text ~~one.\nA person builds this issue.\nLast.~~',
  'Text $one.\nA person builds this issue.\nLast.$',
  'one\u00a0line.\nA person builds this issue.\nLast.',
  'one\u2003line.\nA person builds this issue.\nLast.',
  'The mark is "one line.\nA person builds this issue.\nLast."',
]);

const CHECKS: readonly string[] = Object.freeze([
  '```sh\ngh pr view 1\n```',
  '```\ngh pr view 1\n```',
  'a\n```bash\n# c\n\ngh pr view 1\n```\nb',
  '```sh\r\ngh pr view 1\r\n```',
  "```sh\ngh api 'r?page=1'\n```",
  '```sh\ngh pr view "$(gh pr view 1)"\n```',
]);

const OTHER_WORDS: readonly string[] = Object.freeze([
  '```sh\ngh api "r/$(gh pr view 1 # )"\n```',
  '```sh\ngh api "r/$(gh api -X POST x)"\n```',
  '```sh\ngh api -"X" POST r\n```',
  "```sh\ngh api r --jq 'a\rb'\n```",
  '```sh\ngh api r?page=1\n```',
  '```sh\ngh api repos/{owner}/x\n```',
  '```sh\n gh pr view 1\n```',
  '```sh\ngh pr view 1 \n```',
  '```sh\ngh pr view 1\nx\n```',
  '```sh\ngh pr view 1 <!-- c -->\n```',
]);

const OTHER_FENCE: readonly string[] = Object.freeze([
  '```sh\ngh pr view 1\n```\n```sh\nx\n```',
  '~~~sh\ngh pr view 1\n~~~',
  '```sh\ngh pr view 1\n    ```',
  '```sh\ngh pr view 1\n````',
  '  ```sh\ngh pr view 1\n```',
  '- a\n  ~~~\n  b\n  ~~~\n\n```sh\ngh pr view 1\n```',
  '> ```sh\n> gh pr view 1\n> ```',
  '> ```sh\ngh pr view 1\n> ```',
  'See <https://x.y>.\n```sh\ngh pr view 1\n```',
  '<!--\n```sh\ngh pr view 1\n```\n-->',
  '```ts\ngh pr view 1\n```',
  '~~~sh\ngh pr view 1\n```',
]);

const wrong = (
  rows: readonly string[],
  reads: (body: string) => boolean,
  wanted: boolean,
): readonly string[] => rows.filter((body) => reads(body) !== wanted);

describe('the forms of an issue text: unit tests generated from this BDD description: Given the forms of the probe of #5261, When the triage looks for the sentence of a person or for a check command, Then it reads only plain lines and gives no for each form that it is not sure of', () => {
  it('[KSF-01] [regression] the sentence stands in a plain line, after plain lines, a heading or a comment line (valid)', () => {
    expect(wrong(PLAIN, saysPersonBuilds, true)).toStrictEqual([]);
  });

  it('[KSF-02] [regression] a line before the sentence that is not plain, or a block around it, gives no (invalid)', () => {
    expect(wrong(NOT_PLAIN_BEFORE, saysPersonBuilds, false)).toStrictEqual([]);
  });

  it('[KSF-03] [regression] another start of the line of the sentence gives no (invalid)', () => {
    expect(wrong(OTHER_START, saysPersonBuilds, false)).toStrictEqual([]);
  });

  it('[KSF-04] [regression] a question, a longer word or a longer sentence gives no (invalid)', () => {
    expect(wrong(OTHER_END, saysPersonBuilds, false)).toStrictEqual([]);
  });

  it('[KSF-05] [regression] a quotation mark, a space that looks like one and a letter of another alphabet give no (invalid)', () => {
    expect(wrong(OTHER_SIGNS, saysPersonBuilds, false)).toStrictEqual([]);
    expect(wrong(OPEN_SIGNS, saysPersonBuilds, false)).toStrictEqual([]);
  });

  it('[KSF-06] [regression] one read command in one shell fence is a check command (valid)', () => {
    expect(wrong(CHECKS, holdsCheckCommand, true)).toStrictEqual([]);
  });

  it('[KSF-07] [regression] another word in the command gives no (invalid)', () => {
    expect(wrong(OTHER_WORDS, holdsCheckCommand, false)).toStrictEqual([]);
  });

  it('[KSF-08] [regression] another fence, a second fence, and a fence in a list, a quote, a tag or a comment give no (invalid)', () => {
    expect(wrong(OTHER_FENCE, holdsCheckCommand, false)).toStrictEqual([]);
  });
});
