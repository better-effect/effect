import { describe, expect, it } from '@rstest/core';
import {
  emptyDoProblems,
  flowTagProblems,
  nameProblems,
  tableProblems,
  titleProblems,
} from '../src/form-checks.ts';
import { checkProcessDocs, placesOf } from '../src/model.ts';

const F = 'handbook/tasks/run.md';
const doOf = (body: string): string => `# W\n\n<do>\n${body}\n</do>\n`;

describe('temporary probe of the code review inputs', () => {
  it('[TMP-1] empty do', () => {
    for (const body of [
      '-   ',
      '1.   ',
      '- \n- ',
      '```\n- x\n```',
      '~~~\n1. x\n~~~',
      '',
      'Prose.',
    ]) {
      expect(emptyDoProblems(F, doOf(body))).toStrictEqual([`${F}: the do section has no step`]);
    }
    for (const body of ['  - Work', '  1. Work', '- \n- Work']) {
      expect(emptyDoProblems(F, doOf(body))).toStrictEqual([]);
    }
  });

  it('[TMP-2] flow tags', () => {
    for (const tag of ['when', 'do', 'then']) {
      const found = [`${F}: a knowledge file has ${tag} tags`];
      const real = `<${tag}>\n- Step\n</${tag}>`;
      expect(flowTagProblems(F, `# K\n\nEnd with \`</${tag}>\`.\n\n${real}\n`)).toStrictEqual(
        found,
      );
      expect(flowTagProblems(F, `# K\n\n${real}\n\n${real}\n`)).toStrictEqual(found);
      for (const text of [`\`<${tag}>x</${tag}>\``, `\`\`\`\n${real}\n\`\`\``, `\`<${tag}>\``]) {
        expect(flowTagProblems(F, `# K\n\n${text}\n`)).toStrictEqual([]);
      }
    }
  });

  it('[TMP-3] tables', () => {
    for (const rows of [
      'A | B\n--- | ---\na | b',
      '| A | B\n| --- | ---',
      'A | B |\n--- | --- |',
      'A | B | C\n:-- | :-: | --:',
    ]) {
      expect(tableProblems(F, `# T\n\n${rows}\n`)).toStrictEqual([`${F}:3 is a table row`]);
    }
  });

  it('[TMP-4] fences', () => {
    for (const fence of ['```', '````', '~~~', '~~~~']) {
      const text = `# T\n\n${fence}md\n${fence}sh\n# sample\n| a | b |\n${fence}  \r\n\n# Real\n| c | d |\n`;
      expect(titleProblems(F, text)).toStrictEqual([`${F}:9 is a second title`]);
      expect(tableProblems(F, text)).toStrictEqual([`${F}:10 is a table row`]);
    }
  });

  it('[TMP-5] titles', () => {
    for (const title of ['#  More', '#\tMore', ' # More', '   # More', '# More']) {
      expect(titleProblems(F, `# T\n\n${title}\n`)).toStrictEqual([`${F}:3 is a second title`]);
    }
    for (const line of ['## More', '#word', '    # code']) {
      expect(titleProblems(F, `# T\n\n${line}\n`)).toStrictEqual([]);
    }
  });

  it('[TMP-6] names', () => {
    const base = 'handbook/common-knowledge';
    for (const file of ['topics.md/a.md', 'README.md/a.md', 'Topics/a.md', 'a.b/a.md']) {
      expect(nameProblems(`${base}/${file}`)).toStrictEqual([
        `${base}/${file} is not in lower case with hyphens`,
      ]);
    }
    for (const file of ['topics/README.md', 'topics/a.md']) {
      expect(nameProblems(`${base}/${file}`)).toStrictEqual([]);
    }
  });

  it('[TMP-7] placeholder links', () => {
    const places = placesOf({ folder: 'handbook', entry: 'GUIDE.md' });
    const names = ['<state>', '*', '{a,b}', '$x', '...', '…', 'gone'];
    const text = `# Rules\r\n${names.map((name) => `\`handbook/tasks/${name}.md\``).join(' ')}\r\n`;
    const links = checkProcessDocs(new Map([[F, text]]), places).find(({ id }) => id === 'links');
    expect(links?.problems).toStrictEqual([`${F}:2 names handbook/tasks/gone.md`]);
  });
});
