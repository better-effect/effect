import path from 'node:path';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { readJsonFileSync } from '@better-effect/tools-io/script-io';

export interface SampleCheckSettings {
  readonly pages: readonly string[];
  readonly sources: readonly string[];
}

export interface SampleRunSettings {
  readonly pages: readonly string[];
  readonly packagesFolder: string;
  readonly baseConfig: string;
  readonly dependencies: readonly string[];
  readonly dependencyHost: string;
}

export interface DocSampleSettings {
  readonly check: SampleCheckSettings;
  readonly run: SampleRunSettings;
}

export const CONFIG_OPTION = '--config';

const SETTINGS_LABEL = 'the settings file';

function textOf(value: unknown): string | undefined {
  return isString(value) && value !== '' ? value : undefined;
}

function textsOf(value: unknown): readonly string[] | undefined {
  if (!isArray(value) || value.length === 0) return undefined;
  const texts = value.flatMap((entry) => textOf(entry) ?? []);
  return texts.length === value.length ? texts : undefined;
}

function checkSettingsOf(value: unknown): SampleCheckSettings | undefined {
  if (!isRecord(value)) return undefined;
  const pages = textsOf(value['pages']);
  const sources = textsOf(value['sources']);
  return pages === undefined || sources === undefined ? undefined : { pages, sources };
}

function runSettingsOf(value: unknown): SampleRunSettings | undefined {
  if (!isRecord(value)) return undefined;
  const pages = textsOf(value['pages']);
  const packagesFolder = textOf(value['packagesFolder']);
  const baseConfig = textOf(value['baseConfig']);
  const dependencies = textsOf(value['dependencies']);
  const dependencyHost = textOf(value['dependencyHost']);
  if (
    pages === undefined ||
    packagesFolder === undefined ||
    baseConfig === undefined ||
    dependencies === undefined ||
    dependencyHost === undefined
  ) {
    return undefined;
  }
  return { pages, packagesFolder, baseConfig, dependencies, dependencyHost };
}

export function docSampleSettingsOf(
  file: string | undefined,
  cwd: string,
): DocSampleSettings | undefined {
  if (file === undefined) return undefined;
  const read = readJsonFileSync(path.resolve(cwd, file), SETTINGS_LABEL);
  if (read.kind !== 'ok' || !isRecord(read.value)) return undefined;
  const check = checkSettingsOf(read.value['check']);
  const run = runSettingsOf(read.value['run']);
  return check === undefined || run === undefined ? undefined : { check, run };
}
