import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import { writeAtomic } from '../atomic-write.ts';
import { CHECK_REPORT_FILE } from '../check/output.ts';
import { isMissingPath } from '../node-support.ts';
import type { Ports } from '../ports.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export const GIT_IGNORE_FILE = '.gitignore';

export interface IgnoreResult {
  readonly changedFiles: readonly string[];
  readonly lines: readonly string[];
}

export const IGNORE_UNCHANGED: IgnoreResult = Object.freeze<IgnoreResult>({
  changedFiles: Object.freeze([]),
  lines: Object.freeze([]),
});

const CHECK_IGNORE_ARGS: readonly string[] = Object.freeze([
  '-c',
  'core.excludesFile=',
  'check-ignore',
  '-q',
  '--no-index',
  '--',
  CHECK_REPORT_FILE,
]);

const LINK_REASON = 'it is a link, and git does not follow it: replace the link with a file';

const ENCODING_REASON = 'it is not UTF-8 text: save it as UTF-8';

function unchangedFor(reason: string): IgnoreResult {
  return {
    changedFiles: [],
    lines: [
      `init: ${GIT_IGNORE_FILE} was not changed: ${reason}; add the line ${CHECK_REPORT_FILE} to it by hand`,
    ],
  };
}

function withReportLine(text: string): string {
  const end = text.includes('\r\n') ? '\r\n' : '\n';
  const ended = text === '' || text.endsWith('\n') ? text : `${text}${end}`;
  return `${ended}${CHECK_REPORT_FILE}${end}`;
}

const isLink = (cwd: string, ports: Ports): Op<boolean> =>
  op('isLink')(async (ctx): Promise<boolean> => {
    const { fs } = ports;
    const { realpath, entryExists } = fs;
    if (realpath === undefined) return false;
    const path = join(cwd, GIT_IGNORE_FILE);
    const root = await realpath.call(fs, cwd);
    const real = await ctx.use(
      settle(op('realPathOfIgnoreFile')(async () => realpath.call(fs, path))),
    );
    if (real.kind === 'aborted') return panic(real.reason);
    if (real.kind === 'ok') return real.value !== join(root, GIT_IGNORE_FILE);
    if (!isMissingPath(causeOf(real))) return panic(causeOf(real));
    return entryExists === undefined ? false : entryExists.call(fs, path);
  });

const addReportLine = (cwd: string, ports: Ports): Op<IgnoreResult> =>
  op('addReportLine')(async (ctx): Promise<IgnoreResult> => {
    if (await ctx.use(isLink(cwd, ports))) return unchangedFor(LINK_REASON);
    const path = join(cwd, GIT_IGNORE_FILE);
    const text = (await ports.fs.exists(path)) ? await ports.fs.readText(path) : '';
    if (text.split(/\r?\n/u).includes(CHECK_REPORT_FILE)) return IGNORE_UNCHANGED;
    if (text.includes('\uFFFD') || text.includes('\0')) return unchangedFor(ENCODING_REASON);
    await ctx.use(writeAtomic(ports, path, withReportLine(text)));
    return {
      changedFiles: [GIT_IGNORE_FILE],
      lines: [
        `init: ${GIT_IGNORE_FILE} = added ${CHECK_REPORT_FILE} (check writes its findings to it)`,
      ],
    };
  });

export const ignoreCheckReport = (cwd: string, ports: Ports): Op<IgnoreResult> =>
  op('ignoreCheckReport')(async (ctx): Promise<IgnoreResult> => {
    const asked = await ctx.use(
      settle(
        op('gitCheckIgnore')(async (inner) =>
          ports.exec.run('git', CHECK_IGNORE_ARGS, cwd, { signal: inner.signal }),
        ),
      ),
    );
    if (asked.kind === 'aborted') return panic(asked.reason);
    if (asked.kind === 'ok' && asked.value.code === 0) return IGNORE_UNCHANGED;
    const added = await ctx.use(settle(addReportLine(cwd, ports)));
    if (added.kind === 'aborted') return panic(added.reason);
    return added.kind === 'ok' ? added.value : unchangedFor(errorMessage(causeOf(added)));
  });
