import { argv, cwd } from 'node:process';
import { CONFIG_OPTION, docSampleSettingsOf } from './settings.ts';
import type { DocSampleSettings } from './settings.ts';
import { takeOption } from '@better-effect/tools-io/options';

export interface SampleCommandInput {
  readonly settings: DocSampleSettings;
  readonly rest: readonly string[];
}

export function sampleCommandInputOf(
  args: readonly string[],
  folder: string,
): SampleCommandInput | undefined {
  const { value, rest } = takeOption(args, CONFIG_OPTION);
  const isRepeated = rest.some((arg) => arg.split('=')[0] === CONFIG_OPTION);
  const settings = isRepeated ? undefined : docSampleSettingsOf(value, folder);
  return settings === undefined ? undefined : { settings, rest };
}

export function startSampleCommand(
  file: string,
  command: (args: readonly string[], folder: string) => number,
): void {
  if (argv[1] === file) process.exitCode = command(argv.slice(2), cwd());
}
