import { createHash } from 'node:crypto';
import path from 'node:path';
import process from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { ranOf } from '@better-effect/zf-ports';
import type { Exec } from '@better-effect/zf-ports';
import { ContributeExit, reportOf } from './exit-report.ts';
import { isEntry } from './process-targets.ts';

const REVIEWED_INSTALLER_SHA256 = Object.freeze({
  core: Object.freeze({
    sh: '9d29a920d796d11b00fde9ab0958b616179d88acc25edf0fde8b574bde0227d2',
    ps1: '0eb72d7f9e8158142f5633d8039e3b9d02460581869858fdac95a20bbbc82fef',
  }),
  app: Object.freeze({
    sh: 'b636d66cf54eb42e16e47fb2be419a9ff2ded0dc1ecc3db46fb2cc193dda92c2',
    ps1: 'c973f34ec58fff5448d639da48f7a0a97a0cbb4f156d390cab141e9df889d59e',
  }),
} as const);
const DOWNLOAD_LIMIT_MS = 30_000;
const INSTALL_LIMIT_MS = 300_000;

function refused(line: string): ContributeExit {
  return new ContributeExit({ code: 1, line: `Herdr setup: ${line}` });
}

function reviewedInstaller(part: 'app' | 'core', exec: Exec): Op<string, ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-reviewed-installer')(async (ctx) => {
    const windows = process.platform === 'win32';
    const ext = windows ? 'ps1' : 'sh';
    const url = `https://releases.herdr.dev/${part}/install.${ext}`;
    const downloaded = await ctx.use(
      ranOf(
        exec({
          command: windows ? 'curl.exe' : 'curl',
          args: ['-q', '-fsS', '--proto', '=https', url],
          timeout: DOWNLOAD_LIMIT_MS,
        }),
      ),
    );
    if (downloaded.kind !== 'ran' || downloaded.output.code !== 0)
      return ctx.fail(refused(`unable to download ${url} with curl`));
    const text = downloaded.output.stdout;
    if (createHash('sha256').update(text).digest('hex') !== REVIEWED_INSTALLER_SHA256[part][ext])
      return ctx.fail(
        refused(`unrecognized installer at ${url}. Check the official Herdr installation guide.`),
      );
    return text;
  });
}

function interpreterFor(text: string, windows: boolean) {
  return windows
    ? {
        command: path.join(
          process.env['SystemRoot'] ?? 'C:\\Windows',
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe',
        ),
        args: [
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          Buffer.from(text, 'utf16le').toString('base64'),
        ],
      }
    : { command: '/bin/sh', args: ['-s'], stdin: text };
}

export function installHerdr(tool: string | undefined, exec: Exec): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-install-herdr')(async (ctx) => {
    if (tool !== 'hc' && tool !== 'herdr') return ctx.fail(refused('unknown target'));
    const part = tool === 'hc' ? 'core' : 'app';
    const text = await ctx.use(reviewedInstaller(part, exec));
    const windows = process.platform === 'win32';
    if (part === 'app') {
      const core = await ctx.use(
        ranOf(exec({ command: 'herdr-core', args: ['--version'], timeout: DOWNLOAD_LIMIT_MS })),
      );
      if (core.kind !== 'ran' || core.output.code !== 0)
        return ctx.fail(refused('install hc first and ensure herdr-core is on PATH'));
    }
    const interpreter = interpreterFor(text, windows);
    const done = await ctx.use(ranOf(exec({ ...interpreter, timeout: INSTALL_LIMIT_MS })));
    if (done.kind !== 'ran' || done.output.code !== 0)
      return ctx.fail(
        refused(`vendor installer failed. See https://github.com/herdrdev/herdr-${part}#install`),
      );
    return 0;
  });
}

if (isEntry(import.meta.url)) {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      [
        'HOME',
        'USERPROFILE',
        'LOCALAPPDATA',
        'SYSTEMROOT',
        'PATH',
        'PATHEXT',
        'TEMP',
        'TMP',
        'TMPDIR',
        'APPDATA',
        'PROCESSOR_ARCHITECTURE',
        'PROCESSOR_ARCHITEW6432',
        'COMSPEC',
        'WINDIR',
        'PROGRAMFILES',
        'LANG',
      ].includes(key.toUpperCase()),
    ),
  );
  runMain(installHerdr(process.argv[2], execOf(clean)), {
    exitCode: (failure) => failure.code,
    report: reportOf(console.error),
  });
}
