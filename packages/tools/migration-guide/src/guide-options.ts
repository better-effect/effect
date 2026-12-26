import { takeOption } from '@better-effect/tools-io/options';
import type { GuideSources } from './render-guide-input.ts';

export interface GuidePaths extends GuideSources {
  readonly guide: string;
  readonly llms: string;
}

export interface GuideOptions {
  readonly paths: GuidePaths;
  readonly write: boolean;
}

export const USAGE =
  'usage: render-migration-guide.ts --mapping <file> --catalogue <file> --deviations <file> --guide <file> --llms <file> (--check | --write)';

interface TakenPaths {
  readonly paths: GuidePaths | undefined;
  readonly rest: readonly string[];
}

function isFile(value: string | undefined): value is string {
  return value !== undefined && value !== '' && !value.startsWith('--');
}

function takePaths(args: readonly string[]): TakenPaths {
  const mapping = takeOption(args, '--mapping');
  const catalogue = takeOption(mapping.rest, '--catalogue');
  const deviations = takeOption(catalogue.rest, '--deviations');
  const guide = takeOption(deviations.rest, '--guide');
  const llms = takeOption(guide.rest, '--llms');
  const paths =
    isFile(mapping.value) &&
    isFile(catalogue.value) &&
    isFile(deviations.value) &&
    isFile(guide.value) &&
    isFile(llms.value)
      ? {
          mapping: mapping.value,
          catalogue: catalogue.value,
          deviations: deviations.value,
          guide: guide.value,
          llms: llms.value,
        }
      : undefined;
  return { paths, rest: llms.rest };
}

export function parseGuideOptions(args: readonly string[]): GuideOptions | undefined {
  const { paths, rest } = takePaths(args);
  const check = rest.includes('--check');
  const write = rest.includes('--write');
  if (check === write || rest.some((a) => a !== '--check' && a !== '--write')) return undefined;
  return paths === undefined ? undefined : { paths, write };
}
