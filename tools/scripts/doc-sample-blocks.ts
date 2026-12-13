import { fencedBlocks } from './airlocks/docs-samples-ts.ts';
import type { FencedBlock } from './airlocks/docs-samples-ts.ts';
import {
  DEFAULT_EXPECTED_EXIT,
  EXIT_MARKER_PATTERN,
  FOREIGN_LANGUAGES,
  FRAGMENT_MARKER,
  languageMessage,
  markerMessage,
  MAX_EXIT_CODE,
  MIN_EXIT_CODE,
  RUN_LANGUAGES,
} from './doc-sample-model.ts';
import type { DocSample, PageScan, SampleProblem } from './doc-sample-model.ts';

const NO_SAMPLES: PageScan = { samples: [], problems: [] };

const problemOf = (
  file: string,
  line: number,
  kind: SampleProblem['kind'],
  message: string,
): PageScan => ({ samples: [], problems: [{ file, line, kind, message }] });

function exitCodeOf(word: string): number | undefined {
  const digits = EXIT_MARKER_PATTERN.exec(word)?.[1];
  const code = digits === undefined ? Number.NaN : Number(digits);
  return code >= MIN_EXIT_CODE && code <= MAX_EXIT_CODE ? code : undefined;
}

function sampleOf(
  file: string,
  { openingLine, text }: FencedBlock,
  mode: DocSample['mode'],
  expectedExit: number,
): PageScan {
  const sample = { page: file, line: openingLine, code: text, mode, expectedExit };
  return text === '' ? NO_SAMPLES : { samples: [sample], problems: [] };
}

function scanBlock(file: string, block: FencedBlock): PageScan {
  const [language = '', ...words] = block.info.split(/\s+/u).filter((word) => word !== '');
  if (FOREIGN_LANGUAGES.includes(language)) {
    return problemOf(file, block.openingLine, 'language', languageMessage(language));
  }
  if (!RUN_LANGUAGES.includes(language)) return NO_SAMPLES;
  const [word = ''] = words;
  if (words.length === 0) return sampleOf(file, block, 'run', DEFAULT_EXPECTED_EXIT);
  if (words.length === 1 && word === FRAGMENT_MARKER) {
    return sampleOf(file, block, 'fragment', DEFAULT_EXPECTED_EXIT);
  }
  const code = words.length === 1 ? exitCodeOf(word) : undefined;
  return code === undefined
    ? problemOf(file, block.openingLine, 'marker', markerMessage(words.join(' ')))
    : sampleOf(file, block, 'run', code);
}

export function samplesOfPage(file: string, text: string): PageScan {
  const scans = fencedBlocks(text).map((block) => scanBlock(file, block));
  return {
    samples: scans.flatMap((scan) => scan.samples),
    problems: scans.flatMap((scan) => scan.problems),
  };
}
