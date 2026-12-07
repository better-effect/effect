import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import { LEFT_NOT_ALLOW_LISTED } from '../src/check/fix-sites.ts';
import {
  awaitSource,
  cleanupProjects,
  fixtureProject,
  rewrite,
} from './support/check-fix-sites.ts';
import { projectInfo, readFileText, realPorts } from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'test/a.spec.ts';
const NO_FIXES = 'check --fix: no mechanical fixes';

const TWO_AND_TWO = awaitSource('async () => 1').replace(
  'export { imported, counter };',
  [
    'export const b = op(`b`)(async () => value);',
    'export const c = op(`c`)(async () => make());',
    'export const d = op(`d`)(async () => counter);',
    'export { imported, counter };',
  ].join('\n'),
);

describe('check --fix: site lines and agent step', () => {
  it('[CFP-01] prints fixed lines first, then one line per site in file and line order', async () => {
    const dir = await fixtureProject({ [FILE]: TWO_AND_TWO });
    const { lines } = await rewrite(dir, FILE);
    expect(lines[0]).toBe(`fixed: ${FILE} (require-await)`);
    const sites = lines.slice(1);
    expect(sites).toHaveLength(4);
    expect(sites[0]).toMatch(
      /^check --fix: test\/a\.spec\.ts:13 @typescript-eslint\/require-await: mechanical \(allow-list\)$/,
    );
    expect(sites[2]).toContain(`left for the agent: ${LEFT_NOT_ALLOW_LISTED}`);
  });

  it('[CFP-02] prints no mechanical fixes first when every site is left', async () => {
    const original = awaitSource('async () => make()');
    const dir = await fixtureProject({ [FILE]: original });
    const { lines, text } = await rewrite(dir, FILE);
    expect(text).toBe(original);
    expect(lines[0]).toBe(NO_FIXES);
    expect(lines).toHaveLength(2);
  });

  it('[CFP-03] asks with the producer require-await and writes nothing on another answer', async () => {
    const original = awaitSource('async () => 1');
    const dir = await fixtureProject({ [FILE]: original });
    const questions: string[] = [];
    const outcome = await runCheckCommand(['--fix'], await projectInfo(dir), realPorts, {
      interaction: {
        interactive: true,
        ask: async (question) => {
          questions.push(question);
          return 'n';
        },
      },
    });
    expect(questions.join('\n')).toContain('require-await');
    expect(outcome.lines.join('\n')).not.toContain('fixed:');
    expect(await readFileText(dir, FILE)).toBe(original);
  });

  it('[CFP-04] reads only the named test file', async () => {
    const dir = await fixtureProject({
      [FILE]: awaitSource('async () => 1'),
      'test/other.spec.ts': awaitSource('async () => 2'),
    });
    const { text, lines } = await rewrite(dir, FILE, [FILE]);
    expect(text).toContain('Promise.resolve(1)');
    expect(lines.some((line) => line.includes('other.spec.ts'))).toBe(false);
  });

  it('[CFP-06] [regression] check alone does not report sites', async () => {
    const dir = await fixtureProject({ [FILE]: awaitSource('async () => 1') });
    const outcome = await runCheckCommand([], await projectInfo(dir), realPorts);
    expect(outcome.lines.join('\n')).not.toContain('require-await');
  });

  it('[CFP-07] [regression] a project with no test file prints no site line', async () => {
    const dir = await fixtureProject({ 'src/a.ts': 'export const a = 1;\n' });
    const { lines } = await rewrite(dir, 'src/a.ts');
    expect(lines).toEqual([NO_FIXES]);
  });
});
