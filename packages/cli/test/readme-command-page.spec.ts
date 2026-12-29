import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { describe, expect, it } from '@rstest/core';
import { COMMANDS, USAGE } from '../src/main.ts';
import { REPORT_DIR } from '../src/report-model.ts';
import { PACKAGES_DIR } from './support/project.ts';

interface Part {
  readonly title: string;
  readonly body: string;
}

function partsOf(text: string, marker: string): readonly Part[] {
  return text
    .split(`\n${marker} `)
    .slice(1)
    .map((part) => {
      const end = part.indexOf('\n');
      return { title: part.slice(0, end), body: part.slice(end) };
    });
}

function flagsIn(text: string): readonly string[] {
  return [...text.matchAll(/--[a-z][a-z-]*/g)].map(([flag]) => flag);
}

function usageFlags(command: string): readonly string[] {
  const lines = USAGE.split('\n');
  const at = lines.findIndex((line) => line.startsWith(`  ${command} `));
  return flagsIn(lines[at + 1] ?? '');
}

function sampleIn(text: string): string {
  return text.split('```sh\n')[1]?.split('\n```')[0] ?? '';
}

async function commandSections(): Promise<readonly Part[]> {
  const readme = await readFile(join(PACKAGES_DIR, 'cli', 'README.md'), 'utf8');
  return partsOf(readme, '##').filter(({ title }) => COMMANDS.includes(title));
}

function flagText(sections: readonly Part[], command: string, flag: string): string {
  const section = sections.find(({ title }) => title === command);
  const parts = partsOf(section?.body ?? '', '###');
  return parts.find(({ title }) => flagsIn(title).includes(flag))?.body ?? '';
}

describe('the README as the page of the command', () => {
  it('[RCP-01] has one section for each command @DL-581', async () => {
    const sections = await commandSections();

    expect(sections.map(({ title }) => title)).toStrictEqual([...COMMANDS]);
  });

  it('[RCP-02] has one heading for each flag of a command, in the order of the usage text @DL-326', async () => {
    const sections = await commandSections();
    const found = sections.map(({ title, body }) => [
      title,
      partsOf(body, '###')
        .map((part) => flagsIn(part.title))
        .filter((flags) => flags.length > 0),
    ]);

    expect(found).toStrictEqual(
      COMMANDS.map((command) => [command, usageFlags(command).map((flag) => [flag])]),
    );
  });

  it('[RCP-03] shows a sample for each command and each flag', async () => {
    const sections = await commandSections();
    const missing = COMMANDS.flatMap((command) => {
      const run = `better-effect ${command}`;
      const section = sections.find(({ title }) => title === command);
      const intro = sampleIn(section?.body.split('\n### ')[0] ?? '');
      const flags = usageFlags(command).filter((flag) => {
        const sample = sampleIn(flagText(sections, command, flag));
        return !sample.includes(run) || !sample.includes(flag);
      });
      return intro.includes(run) ? flags : [command, ...flags];
    });

    expect(missing).toStrictEqual([]);
  });

  it('[RCP-04] names the default report folder and the default batch size of the code', async () => {
    const sections = await commandSections();

    expect(flagText(sections, 'upgrade', '--report-dir')).toContain(
      `The default is \`${REPORT_DIR}\`.`,
    );
    expect(flagText(sections, 'check', '--batch-size')).toContain(
      `The default is ${String(CHECK_DEFAULTS.agentBatchSize)}.`,
    );
  });
});
