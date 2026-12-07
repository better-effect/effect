import { globSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ts } from '@rslint/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { parseJson } from '../airlocks/script-io.ts';
import { hostRunProblems, runLintHost } from '../lint-host-run.ts';
import type { HostRunResult } from '../lint-host-run.ts';

type HostName = 'rslint' | 'eslint';

interface Finding {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
}

interface HostRun {
  readonly result: HostRunResult;
  readonly findings: readonly Finding[];
}

interface Agreement {
  readonly agree: boolean;
  readonly problems: readonly string[];
  readonly differences: readonly string[];
}

interface ConfigBlock {
  readonly files: readonly string[] | undefined;
  readonly rules: Readonly<Record<string, unknown>>;
}

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const HOSTS: readonly HostName[] = ['rslint', 'eslint'];
const REPO_TARGETS: readonly string[] = ['packages', 'tools'];
const VIOLATIONS_FOLDER = 'tools/lint-fixtures/violations/';
const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';
const WHOLE_REPO_TIMEOUT_MS = 300_000;
const COMPLETED_WITH_FINDINGS = { status: 1 };
const UNREACHABLE_SPEC = 'packages/core/test/unreachable.spec.ts';
const NAMED_ERROR_SPEC = 'packages/core/test/named-error.spec.ts';
const SOURCE_FILE = 'packages/core/src/index.ts';
const REQUIRE_AWAIT = '@typescript-eslint/require-await';
const NO_UNNECESSARY_CONDITION = '@typescript-eslint/no-unnecessary-condition';
const NO_FLOATING_PROMISES = '@typescript-eslint/no-floating-promises';
const DOT_NOTATION = '@typescript-eslint/dot-notation';
const ESLINT_ONLY_RULES: readonly string[] = ['@typescript-eslint/promise-function-async'];
const RSLINT_CONFIG = 'rslint.config.ts';
const ESLINT_CONFIG = 'eslint.config.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const readString = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
};

const readNumber = (record: Record<string, unknown>, key: string): number | undefined => {
  const value = record[key];
  if (typeof value === 'number') {
    return value;
  }
  return undefined;
};

const parsePayload = async (text: string): Promise<unknown> => {
  const parsed = await parseJson(text, 'lint host output');
  return parsed.kind === 'ok' ? parsed.value : undefined;
};

const relativeFile = (file: string): string =>
  path.isAbsolute(file) ? path.relative(repoRoot, file) : file;

const toFinding = (
  file: string | undefined,
  line: number | undefined,
  rule: string | undefined,
): Finding[] =>
  file === undefined || line === undefined || rule === undefined
    ? []
    : [{ file: relativeFile(file), line, rule }];

const parseRslint = async (stdout: string): Promise<Finding[]> => {
  const findings: Finding[] = [];
  for (const text of stdout.split('\n').filter((entry) => entry.trim() !== '')) {
    const entry = await parsePayload(text);
    if (isRecord(entry)) {
      const range = entry['range'];
      const start = isRecord(range) ? range['start'] : undefined;
      findings.push(
        ...toFinding(
          readString(entry, 'filePath'),
          isRecord(start) ? readNumber(start, 'line') : undefined,
          readString(entry, 'ruleName'),
        ),
      );
    }
  }
  return findings;
};

const parseEslint = async (stdout: string): Promise<Finding[]> => {
  const files = asList(await parsePayload(stdout));
  return files.flatMap((fileEntry) => {
    if (!isRecord(fileEntry)) {
      return [];
    }
    const filePath = readString(fileEntry, 'filePath');
    return asList(fileEntry['messages']).flatMap((message) =>
      isRecord(message)
        ? toFinding(filePath, readNumber(message, 'line'), readString(message, 'ruleId'))
        : [],
    );
  });
};

const runHost = async (host: HostName): Promise<HostRun> => {
  const args = host === 'rslint' ? ['--format', 'jsonline'] : ['-f', 'json'];
  const result = runLintHost({
    bin: path.join(repoRoot, 'node_modules/.bin', host),
    args: [...args, ...REPO_TARGETS],
    cwd: repoRoot,
    label: `${host} ${REPO_TARGETS.join(' ')}`,
  });
  const findings =
    host === 'rslint' ? await parseRslint(result.stdout) : await parseEslint(result.stdout);
  return { result, findings };
};

const typedTriples = (run: HostRun, keep: (finding: Finding) => boolean): readonly string[] =>
  [
    ...new Set(
      run.findings
        .filter((finding) => finding.rule.startsWith(TYPESCRIPT_ESLINT_PREFIX) && keep(finding))
        .map((finding) => `${finding.file}:${String(finding.line)}:${finding.rule}`),
    ),
  ].sort();

const inViolations = (finding: Finding): boolean => finding.file.startsWith(VIOLATIONS_FOLDER);
const outsideViolations = (finding: Finding): boolean => !inViolations(finding);

const compareHosts = (
  rslint: HostRun,
  eslint: HostRun,
  keep: (finding: Finding) => boolean,
): Agreement => {
  const problems = [
    ...hostRunProblems(rslint.result, COMPLETED_WITH_FINDINGS).map(
      (problem) => `rslint ${problem}`,
    ),
    ...hostRunProblems(eslint.result, COMPLETED_WITH_FINDINGS).map(
      (problem) => `eslint ${problem}`,
    ),
  ];
  const fromRslint = typedTriples(rslint, keep);
  const fromEslint = typedTriples(eslint, keep);
  const differences = [
    ...fromRslint
      .filter((triple) => !fromEslint.includes(triple))
      .map((triple) => `only rslint: ${triple}`),
    ...fromEslint
      .filter((triple) => !fromRslint.includes(triple))
      .map((triple) => `only eslint: ${triple}`),
  ];
  return { agree: problems.length === 0 && differences.length === 0, problems, differences };
};

const syntheticRun = (fields: Partial<HostRunResult>, findings: readonly Finding[]): HostRun => ({
  result: {
    status: 1,
    signal: null,
    errorCode: undefined,
    stdout: '',
    stderr: '',
    attempts: 1,
    crash: undefined,
    ...fields,
  },
  findings,
});

const toConfigBlock = (entry: unknown): ConfigBlock[] => {
  if (!isRecord(entry) || !isRecord(entry['rules'])) {
    return [];
  }
  const files = entry['files'];
  const patterns = asList(files).filter((pattern) => typeof pattern === 'string');
  return [{ files: files === undefined ? undefined : patterns, rules: entry['rules'] }];
};

const loadConfigBlocks = async (configFile: string): Promise<readonly ConfigBlock[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, configFile)).href);
  return isRecord(loaded) ? asList(loaded['default']).flatMap(toConfigBlock) : [];
};

const levelName = (setting: unknown): string | undefined => {
  const level = Array.isArray(setting) ? asList(setting)[0] : setting;
  return typeof level === 'string' ? level : undefined;
};

const blocksFor = (blocks: readonly ConfigBlock[], file: string): readonly ConfigBlock[] =>
  blocks.filter(
    (block) =>
      block.files === undefined ||
      globSync([...block.files], { cwd: repoRoot, exclude: ['**/node_modules/**'] }).includes(file),
  );

const effectiveLevel = (applying: readonly ConfigBlock[], rule: string): string | undefined => {
  let level: string | undefined;
  for (const block of applying) {
    const setting = block.rules[rule];
    if (setting !== undefined) {
      level = levelName(setting);
    }
  }
  return level;
};

const rulesTurnedOn = (blocks: readonly ConfigBlock[]): readonly string[] =>
  blocks
    .flatMap((block) => Object.entries(block.rules))
    .filter(
      ([rule, setting]) =>
        rule.startsWith(TYPESCRIPT_ESLINT_PREFIX) && levelName(setting) !== 'off',
    )
    .map(([rule]) => rule);

const presetRulesTurnedOn = (): readonly string[] =>
  rulesTurnedOn(ts.configs.strictTypeChecked.flatMap(toConfigBlock));

const runs = new Map<HostName, HostRun>();

const runFor = (host: HostName): HostRun => {
  const run = runs.get(host);
  return run ?? syntheticRun({ status: null, crash: 'host did not run' }, []);
};

describe('rslint and ESLint agree on typescript-eslint findings', () => {
  beforeAll(async () => {
    for (const host of HOSTS) {
      runs.set(host, await runHost(host));
    }
  }, WHOLE_REPO_TIMEOUT_MS);

  it('[RA-01][regression] on the violations folder both hosts report the same typescript-eslint file, line and rule for every rule the ESLint root config turns on, except the ESLint-only rules', async () => {
    const eslintRules = rulesTurnedOn(await loadConfigBlocks(ESLINT_CONFIG));
    const rslintRules = rulesTurnedOn(await loadConfigBlocks(RSLINT_CONFIG));
    expect(rslintRules.filter((rule) => ESLINT_ONLY_RULES.includes(rule))).toEqual([]);
    const compared = (finding: Finding): boolean =>
      inViolations(finding) &&
      eslintRules.includes(finding.rule) &&
      !ESLINT_ONLY_RULES.includes(finding.rule);
    const verdict = compareHosts(runFor('rslint'), runFor('eslint'), compared);
    expect(verdict).toEqual({ agree: true, problems: [], differences: [] });
    expect(typedTriples(runFor('eslint'), compared).length).toBeGreaterThan(0);
  });

  it('[RA-02][regression] on the repository lint targets neither host reports a typescript-eslint finding', () => {
    for (const host of HOSTS) {
      expect({ host, triples: typedTriples(runFor(host), outsideViolations) }).toEqual({
        host,
        triples: [],
      });
    }
  });

  it('[RA-03] the root rslint config turns on every rule of the strictTypeChecked preset', async () => {
    const blocks = await loadConfigBlocks(RSLINT_CONFIG);
    const wanted = presetRulesTurnedOn();
    expect(wanted).toContain(NO_UNNECESSARY_CONDITION);
    expect(wanted).toContain(NO_FLOATING_PROMISES);
    const applying = blocksFor(blocks, SOURCE_FILE);
    const missing = wanted.filter((rule) => {
      const level = effectiveLevel(applying, rule);
      return level === undefined || level === 'off';
    });
    expect(missing).toEqual([]);
  });

  it('[RA-04] the root rslint config turns require-await off only for the unreachable spec', async () => {
    const blocks = await loadConfigBlocks(RSLINT_CONFIG);
    expect(effectiveLevel(blocksFor(blocks, UNREACHABLE_SPEC), REQUIRE_AWAIT)).toBe('off');
    const elsewhere = effectiveLevel(blocksFor(blocks, NAMED_ERROR_SPEC), REQUIRE_AWAIT);
    expect(elsewhere === undefined || elsewhere === 'off').toBe(false);
  });
});

describe('rule ownership', () => {
  it('[RA-08] dot-notation is the only typescript-eslint rule that the root rslint config turns on and the ESLint root config does not', async () => {
    const eslintRules = rulesTurnedOn(await loadConfigBlocks(ESLINT_CONFIG));
    const rslintOnly = rulesTurnedOn(await loadConfigBlocks(RSLINT_CONFIG)).filter(
      (rule) => !eslintRules.includes(rule),
    );
    expect(rslintOnly).toEqual([DOT_NOTATION]);
  });
});

describe('agreement verdicts', () => {
  const finding: Finding = { file: 'packages/a/src/x.ts', line: 3, rule: NO_FLOATING_PROMISES };

  it('[RA-05] a host that exits with status 137 is a problem, never an agreement on no findings', () => {
    const crashed = syntheticRun({ status: 137 }, []);
    const healthy = syntheticRun({}, []);
    expect(compareHosts(crashed, healthy, outsideViolations)).toEqual({
      agree: false,
      problems: ['rslint exit status 137, expected 1'],
      differences: [],
    });
    expect(compareHosts(healthy, crashed, outsideViolations).problems).toEqual([
      'eslint exit status 137, expected 1',
    ]);
  });

  it('[RA-06] two empty finding sets agree, and a difference names the side and the triple', () => {
    const empty = syntheticRun({}, []);
    expect(compareHosts(empty, empty, outsideViolations)).toEqual({
      agree: true,
      problems: [],
      differences: [],
    });
    const verdict = compareHosts(
      syntheticRun({}, [finding]),
      syntheticRun({}, []),
      outsideViolations,
    );
    expect(verdict.agree).toBe(false);
    expect(verdict.differences).toEqual([`only rslint: ${finding.file}:3:${finding.rule}`]);
    expect(compareHosts(empty, syntheticRun({}, [finding]), outsideViolations).differences).toEqual(
      [`only eslint: ${finding.file}:3:${finding.rule}`],
    );
  });

  it('[RA-07] findings of other rules and a repeated finding do not break an agreement', () => {
    const other: Finding = { file: finding.file, line: 9, rule: 'no-eval' };
    const verdict = compareHosts(
      syntheticRun({}, [finding, finding, other]),
      syntheticRun({}, [finding]),
      outsideViolations,
    );
    expect(verdict).toEqual({ agree: true, problems: [], differences: [] });
  });
});
