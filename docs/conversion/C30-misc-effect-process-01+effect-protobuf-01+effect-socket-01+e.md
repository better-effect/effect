# Conversion bundle C30-misc-effect-process-01+effect-protobuf-01+effect-socket-01+e (process, protobuf, socket, testing, workers (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/process/ChildProcess.md -->

# packages/effect/process/ChildProcess → better-effect

Upstream purpose: Describes a command to run as an immutable value: a program with arguments and options (working directory, environment, shell, stdin/stdout/stderr wiring, extra file descriptors, kill signal and forced-kill delay), or a pipeline of two commands. Commands are built from a string, an array or a template literal, can be prefixed, re-rooted and given environment variables, and are themselves effects that yield a process handle when a spawner service is present.

Module disposition: platform → `spawn(file, args, options)` from `node:child_process` with `signal` from the op; a command "value" is the argument tuple you would pass to it

Package fate: see package summary (`process/index`)

## Exports (26)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Command` | type | `platform` | `type Cmd = { file: string; args: readonly string[]; options?: SpawnOptions }`, run with `spawn(cmd.file, cmd.args, { ...cmd.options, signal })` | A command you want to pass around is three fields. `SpawnOptions` from `node:child_process`. It is not an op until you run it |
| `StandardCommand` | interface | `platform` | `{ file: 'git', args: ['log', '--oneline'] }` | The non-piped case is the only case that needs a value |
| `PipedCommand` | interface | `platform` | `const a = spawn('git', ['log'], { signal }); const b = spawn('head', ['-n', '5'], { signal }); a.stdout.pipe(b.stdin)` | A pipeline is two processes and one `pipe`. execa: `await execa('git', ['log']).pipe('head', ['-n', '5'])` |
| `PipeFromOption` | type | `platform` | `a.stdout`, `a.stderr`, or `a.stdio[3]` (with `stdio: ['pipe', 'pipe', 'pipe', 'pipe']`) | Upstream `'all'` (stdout and stderr interleaved): `a.stdout.pipe(b.stdin, { end: false }); a.stderr.pipe(b.stdin, { end: false })` then end stdin on `a`'s `close`; or execa `{ all: true }` |
| `PipeToOption` | type | `platform` | `b.stdin` or `b.stdio[3]` | The destination is a writable stream on the second process |
| `PipeOptions` | interface | `platform` | `a.stderr.pipe(b.stdio[3] as Writable)` | Both ends are named by picking the stream. execa: `z.pipe(z.pipe(z.pipe(S, file), args), { from: 'stderr', to: 'fd3' })` |
| `CommandInput` | type | `platform` | `stdio: ['pipe' \| 'inherit' \| 'ignore' \| 'overlapped' \| fd, …]`; from a Web Stream: `Readable.fromWeb(source).pipe(child.stdin)` | First entry of the `stdio` option. `Readable` from `node:stream` |
| `CommandOutput` | type | `platform` | `stdio: ['ignore', 'pipe', 'inherit']`; into a Web Stream sink: `await Readable.toWeb(child.stdout).pipeTo(writable, { signal })` | Second and third entries of `stdio`. Upstream sinks become `WritableStream`s (C12) |
| `Signal` | type | `platform` | `NodeJS.Signals` (`'SIGTERM'`, `'SIGKILL'`, …) | The type already exists in `@types/node` |
| `Encoding` | type | `platform` | `BufferEncoding`; `child.stdin.setDefaultEncoding('utf8')`, `child.stdout.setEncoding('utf8')` | The type already exists in `@types/node` |
| `KillOptions` | interface | `platform` | `spawn(file, args, { signal, killSignal: 'SIGTERM' })`; escalation: `const t = setTimeout(() => child.kill('SIGKILL'), 5_000); child.once('exit', () => clearTimeout(t))` | Aborting the op's `signal` sends `killSignal`. The forced kill is two lines, or execa's `forceKillAfterDelay`. A helper that packages both is Q-C30-01 |
| `StdinConfig` | interface | `platform` | `child.stdin.end(input)`; to keep stdin open after the source ends: `source.pipe(child.stdin, { end: false })` | Upstream `endOnDone` is the `end` option of `pipe`; `encoding` is the second argument of `write` / `end` |
| `StdoutConfig` | interface | `platform` | `stdio: ['ignore', 'pipe', 'pipe']` then `child.stdout` | An options wrapper around one `stdio` entry |
| `StderrConfig` | interface | `platform` | `stdio: ['ignore', 'pipe', 'inherit']` (child errors go straight to the parent's stderr) | An options wrapper around one `stdio` entry |
| `AdditionalFdConfig` | type | `platform` | `const child = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] }); const fd3 = child.stdio[3] as Duplex` | Extra descriptors are extra entries in `stdio`; read, write or both on the resulting stream |
| `CommandOptions` | interface | `platform` | `{ cwd, env: { ...process.env, API_KEY: reveal(deps.apiKey) }, shell: false, detached: false, windowsHide: true, stdio, signal, killSignal }` | `SpawnOptions`. Upstream `extendEnv: false` is leaving out `...process.env`. Secrets stay `Redacted<string>` (`@better-effect/config`) until this line, where `reveal` is greppable |
| `isCommand` | const | `not-needed` | Nothing to check: there is no command class; a `Cmd` is the shape you declared | No runtime brands (CC-08) |
| `isStandardCommand` | const | `not-needed` | Nothing to narrow: a pipeline is not a variant of the value, it is a second `spawn` | No tagged command union |
| `isPipedCommand` | const | `not-needed` | Nothing to narrow: see `isStandardCommand` | No tagged command union |
| `make` | const | `platform` | `spawn('git', ['log', '--oneline', '-n', String(n)], { signal })`; with a template: `` execa({ cancelSignal: signal })`git log --oneline -n ${n}` `` | Upstream accepts a string, an array or a template literal. The array form is the platform; the template form is execa (interpolated values are single arguments there too) |
| `pipeTo` | const | `platform` | `await pipeline(a.stdout, b.stdin)` (`node:stream/promises`), or `a.stdout.pipe(b.stdin)` | `pipeline` also propagates errors and closes both ends |
| `prefix` | const | `platform` | `spawn('nice', ['-n', '10', cmd.file, ...cmd.args], { signal })` | Prepending a program is an array spread |
| `setCwd` | const | `platform` | `spawn(cmd.file, cmd.args, { ...cmd.options, cwd: '/srv/app', signal })` | Object spread |
| `setEnv` | const | `platform` | `{ ...cmd.options, env: { ...process.env, ...cmd.options?.env, NODE_ENV: 'test' } }` | Object spread; later keys win, as upstream |
| `parseFdName` | const | `not-needed` | `Number(name.slice(2))` if you kept the `fd3` naming; with `stdio` the index is the number | Descriptors are array positions, so there is no name to parse |
| `fdName` | const | `not-needed` | `` `fd${index}` `` if you want the label for a log line | See `parseFdName` |

## You already have this

A command algebra with constructors, guards and combinators, for something that is a string, an array of strings and an options object.

**The platform already does it** (`platform`, 21)

- `ChildProcess.Command` → `type Cmd = { file: string; args: readonly string[]; options?: SpawnOptions }`, run with `spawn(cmd.file, cmd.args, { ...cmd.options, signal })`
- `ChildProcess.StandardCommand` → `{ file: 'git', args: ['log', '--oneline'] }`
- `ChildProcess.PipedCommand` → `const a = spawn('git', ['log'], { signal }); const b = spawn('head', ['-n', '5'], { signal }); a.stdout.pipe(b.stdin)`
- `ChildProcess.PipeFromOption` → `a.stdout`, `a.stderr`, or `a.stdio[3]` (with `stdio: ['pipe', 'pipe', 'pipe', 'pipe']`)
- `ChildProcess.PipeToOption` → `b.stdin` or `b.stdio[3]`
- `ChildProcess.PipeOptions` → `a.stderr.pipe(b.stdio[3] as Writable)`
- `ChildProcess.CommandInput` → `stdio: ['pipe' | 'inherit' | 'ignore' | 'overlapped' | fd, …]`; from a Web Stream: `Readable.fromWeb(source).pipe(child.stdin)`
- `ChildProcess.CommandOutput` → `stdio: ['ignore', 'pipe', 'inherit']`; into a Web Stream sink: `await Readable.toWeb(child.stdout).pipeTo(writable, { signal })`
- `ChildProcess.Signal` → `NodeJS.Signals` (`'SIGTERM'`, `'SIGKILL'`, …)
- `ChildProcess.Encoding` → `BufferEncoding`; `child.stdin.setDefaultEncoding('utf8')`, `child.stdout.setEncoding('utf8')`
- `ChildProcess.KillOptions` → `spawn(file, args, { signal, killSignal: 'SIGTERM' })`; escalation: `const t = setTimeout(() => child.kill('SIGKILL'), 5_000); child.once('exit', () => clearTimeout(t))`
- `ChildProcess.StdinConfig` → `child.stdin.end(input)`; to keep stdin open after the source ends: `source.pipe(child.stdin, { end: false })`
- `ChildProcess.StdoutConfig` → `stdio: ['ignore', 'pipe', 'pipe']` then `child.stdout`
- `ChildProcess.StderrConfig` → `stdio: ['ignore', 'pipe', 'inherit']` (child errors go straight to the parent's stderr)
- `ChildProcess.AdditionalFdConfig` → `const child = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] }); const fd3 = child.stdio[3] as Duplex`
- `ChildProcess.CommandOptions` → `{ cwd, env: { ...process.env, API_KEY: reveal(deps.apiKey) }, shell: false, detached: false, windowsHide: true, stdio, signal, killSignal }`
- `ChildProcess.make` → `spawn('git', ['log', '--oneline', '-n', String(n)], { signal })`; with a template: `` execa({ cancelSignal: signal })`git log --oneline -n ${n}` ``
- `ChildProcess.pipeTo` → `await pipeline(a.stdout, b.stdin)` (`node:stream/promises`), or `a.stdout.pipe(b.stdin)`
- `ChildProcess.prefix` → `spawn('nice', ['-n', '10', cmd.file, ...cmd.args], { signal })`
- `ChildProcess.setCwd` → `spawn(cmd.file, cmd.args, { ...cmd.options, cwd: '/srv/app', signal })`
- `ChildProcess.setEnv` → `{ ...cmd.options, env: { ...process.env, ...cmd.options?.env, NODE_ENV: 'test' } }`

**The concept is gone; write this instead** (`not-needed`, 5)

- `ChildProcess.isCommand` → Nothing to check: there is no command class; a `Cmd` is the shape you declared
- `ChildProcess.isStandardCommand` → Nothing to narrow: a pipeline is not a variant of the value, it is a second `spawn`
- `ChildProcess.isPipedCommand` → Nothing to narrow: see `isStandardCommand`
- `ChildProcess.parseFdName` → `Number(name.slice(2))` if you kept the `fd3` naming; with `stdio` the index is the number
- `ChildProcess.fdName` → `` `fd${index}` `` if you want the label for a log line

## Use these instead

- [execa](https://www.npmjs.com/package/execa): process execution with a promise API: template strings, piping between processes, line iteration, `cancelSignal`, `forceKillAfterDelay`. Fits because: takes an `AbortSignal`, so `airlock({ classify: toCommandFailed })((signal) => execa(file, args, { cancelSignal: signal }))` is the whole integration; arguments are an array, so nothing is quoted; MIT.
- [tinyexec](https://www.npmjs.com/package/tinyexec): a very small `spawn` wrapper: `await x(file, args)` gives `{ stdout, stderr, exitCode }`, and the result is async-iterable by line. Fits because: accepts `signal` and `timeout`, no dependencies worth mentioning; enough for build scripts and CLIs; MIT.
- [nano-spawn](https://www.npmjs.com/package/nano-spawn): minimal promise-based `spawn` with good error messages and line iteration. Fits because: a thin layer over `node:child_process`, so every `spawn` option (including `signal`) passes through; MIT.

Recipe used by the rows (better-effect TypeScript, a sketch against the `@better-effect/core` prototype; Q-C30-01 decides whether it ships):

```ts
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { NamedError, airlock } from '@better-effect/core';

const execFileP = promisify(execFile);

class CommandFailed extends NamedError('CommandFailed')<{
  file: string;
  code: number | string | undefined; // exit code, or a spawn error code such as ENOENT
  signal: string | undefined;
  stderr: string;
}> {}

export const exec = (file: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) =>
  airlock({ classify: (cause) => {
      const e = cause as { code?: number | string; signal?: string; stderr?: string };
      return new CommandFailed({ file, code: e.code, signal: e.signal, stderr: e.stderr ?? '' });
    } })((signal) => execFileP(file, [...args], { ...options, signal, encoding: 'utf8' }));

// const { stdout } = await use(exec('git', ['rev-parse', 'HEAD']));
```

## Notes and gaps

- Cancellation: `spawn(file, args, { signal })` kills the child when the op is aborted (CC-02). Upstream ties the process to a scope; here the op's signal plays that role, and `await once(child, 'exit')` before returning guarantees the child is gone when the op settles.
- Structured clean-up when the child must not outlive a block: `resource(async () => spawn(file, args), async (child) => { child.kill(); await once(child, 'exit') })` from `@better-effect/core` (CC-05), used as `await using lease = scope(); const child = await use(lease.adopt(resource(…)))` (the lease hands back the resource itself, DL-110).
- Shell mode (`shell: true`) is where quoting matters and where injection lives. Rows use `shell: false` (the default) and argument arrays; see `process/CommandLine`.
- Web Streams: `Readable.toWeb(child.stdout)` and `Writable.toWeb(child.stdin)` connect a child to `@better-effect/stream` operators such as `splitLines` (N-C08-05, N-C18-01).
- Q-C30-01 (open, user-owned: package-or-recipe, H1 §6): does the process-main recipe (`airlocks/main.ts`) ship a process helper, say `exec(file, args, options)` returning `Op<{ stdout: string; stderr: string }, CommandFailed, {}>`, with the op's `signal` wired to the child (kill signal, then a forced kill after a delay), a typed non-zero-exit failure and a line-stream variant; or is the documented way a recipe on `node:child_process` (`promisify(execFile)` and `spawn`) or `execa` lifted with `airlock`? Working assumption in every row: recipe, no helper. Sub-question: if a helper ships, do Bun (`Bun.spawn`) and Deno (`Deno.Command`) get the same helper in their recipes?

---
<!-- file: api/packages/effect/process/ChildProcessSpawner.md -->

# packages/effect/process/ChildProcessSpawner → better-effect

Upstream purpose: The service that turns a command value into a running process, and the handle it returns: process id, exit code and exit status (code or signal), a running check, kill with options, stdin as a sink, stdout/stderr/combined output as byte streams, access to extra file descriptors, and unref/re-ref. A constructor derives convenience operations from one `spawn` function: wait for the exit code, collect output as a string or as lines, or stream it.

Module disposition: platform → the `ChildProcess` object returned by `spawn`, plus `text()` from `node:stream/consumers` and `readline` (or `@better-effect/stream` `splitLines`) for output; a narrow `exec` port in `deps` when tests must not spawn

Package fate: see package summary (`process/index`)

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ExitCode` | type | `platform` | `number` (`child.exitCode`, or `const [code] = await once(child, 'exit')`) | No branded numbers (C08 `Brand` convention). `null` while running or when killed by a signal |
| `ExitCode` | const | `not-needed` | Nothing to construct: the code is the number the runtime gives you | Brand constructor |
| `ExitStatus` | type | `platform` | `const [code, signal] = await once(child, 'exit') as [number \| null, NodeJS.Signals \| null]` | As a data union if you want one: `{ kind: 'exited'; code: number } \| { kind: 'signaled'; signal: NodeJS.Signals }` (`kind` discriminant, convention) |
| `ProcessId` | type | `platform` | `number \| undefined` (`child.pid`) | `undefined` when the spawn failed |
| `ProcessId` | const | `not-needed` | Nothing to construct | Brand constructor |
| `Reref` | type | `platform` | `child.ref()` | The undo of `child.unref()` is a method, not a returned effect |
| `ChildProcessHandle` | interface | `platform` | `child.pid`, `child.exitCode`, `child.kill('SIGTERM')`, `child.stdin`, `child.stdout`, `child.stderr`, `child.stdio[3]`, `child.unref()`; running: `child.exitCode === null && child.signalCode === null` | `ChildProcess` from `node:child_process`. Streams are Node streams; `Readable.toWeb(child.stdout)` for a Web Stream. Combined output: read both, or execa `{ all: true }` |
| `makeHandle` | const | `not-needed` | Nothing to construct in production. In a test, fake the port, not the handle: `fakeDeps({ exec: async () => ({ stdout: 'abc123\n', stderr: '' }) })` | Tests should not need a fake process object; they need a fake answer |
| `make` | const | `platform` | `const out = await text(child.stdout)`; lines: `for await (const line of createInterface({ input: child.stdout })) handle(line)`; exit code: `const [code] = await once(child, 'exit')` | The derived helpers, each one call: `text` from `node:stream/consumers`, `createInterface` from `node:readline`. With Web Streams: `splitLines(Readable.toWeb(child.stdout).pipeThrough(new TextDecoderStream()))` (`@better-effect/stream`) |
| `ChildProcessSpawner` | class | `open` | Q-C30-01. Today: a port in `deps`, `type Exec = (file: string, args: readonly string[]) => Op<{ stdout: string; stderr: string }, CommandFailed, {}>`, implemented by the `exec` recipe in `process/ChildProcess` and provided with `wire({ exec: () => exec })` | Q-C30-01 (open, user-owned: package-or-recipe, H1 §6): does the process-main recipe (`airlocks/main.ts`) ship a process helper, say `exec(file, args, options)` returning `Op<{ stdout: string; stderr: string }, CommandFailed, {}>`, with the op's `signal` wired to the child (kill signal, then a forced kill after a delay), a typed non-zero-exit failure and a line-stream variant; or is the documented way a recipe on `node:child_process` (`promisify(execFile)` and `spawn`) or `execa` lifted with `airlock`? Working assumption in every row: recipe, no helper. Sub-question: if a helper ships, do Bun (`Bun.spawn`) and Deno (`Deno.Command`) get the same helper in their recipes? |

## You already have this

A service tag in front of `spawn`, and branded numbers for the exit code and the pid, in case someone adds them together by accident.

**The platform already does it** (`platform`, 6)

- `ChildProcessSpawner.ExitCode` (type) → `number` (`child.exitCode`, or `const [code] = await once(child, 'exit')`)
- `ChildProcessSpawner.ExitStatus` → `const [code, signal] = await once(child, 'exit') as [number | null, NodeJS.Signals | null]`
- `ChildProcessSpawner.ProcessId` (type) → `number | undefined` (`child.pid`)
- `ChildProcessSpawner.Reref` → `child.ref()`
- `ChildProcessSpawner.ChildProcessHandle` → `child.pid`, `child.exitCode`, `child.kill('SIGTERM')`, `child.stdin`, `child.stdout`, `child.stderr`, `child.stdio[3]`, `child.unref()`; running: `child.exitCode === null && child.signalCode === null`
- `ChildProcessSpawner.make` → `const out = await text(child.stdout)`; lines: `for await (const line of createInterface({ input: child.stdout })) handle(line)`; exit code: `const [code] = await once(child, 'exit')`

**The concept is gone; write this instead** (`not-needed`, 3)

- `ChildProcessSpawner.ExitCode` (const) → Nothing to construct: the code is the number the runtime gives you
- `ChildProcessSpawner.ProcessId` (const) → Nothing to construct
- `ChildProcessSpawner.makeHandle` → Nothing to construct in production. In a test, fake the port, not the handle: `fakeDeps({ exec: async () => ({ stdout: 'abc123\n', stderr: '' }) })`

**Still open; what you write today** (`open`, 1)

- `ChildProcessSpawner.ChildProcessSpawner` → Q-C30-01. Today: a port in `deps`, `type Exec = (file: string, args: readonly string[]) => Op<{ stdout: string; stderr: string }, CommandFailed, {}>`, implemented by the `exec` recipe in `process/ChildProcess` and provided with `wire({ exec: () => exec })`

## Use these instead

- [execa](https://www.npmjs.com/package/execa): process execution with a promise API: template strings, piping between processes, line iteration, `cancelSignal`, `forceKillAfterDelay`. Fits because: takes an `AbortSignal`, so `airlock({ classify: toCommandFailed })((signal) => execa(file, args, { cancelSignal: signal }))` is the whole integration; arguments are an array, so nothing is quoted; MIT.
- [tinyexec](https://www.npmjs.com/package/tinyexec): a very small `spawn` wrapper: `await x(file, args)` gives `{ stdout, stderr, exitCode }`, and the result is async-iterable by line. Fits because: accepts `signal` and `timeout`, no dependencies worth mentioning; enough for build scripts and CLIs; MIT.
- [nano-spawn](https://www.npmjs.com/package/nano-spawn): minimal promise-based `spawn` with good error messages and line iteration. Fits because: a thin layer over `node:child_process`, so every `spawn` option (including `signal`) passes through; MIT.

## Notes and gaps

- Why a port and not the real thing in `deps`: an op that shells out is tested by handing it a fake `exec` through `fakeDeps` (`@better-effect/test`), which is the role the replaceable spawner service plays upstream.
- Non-zero exit: `promisify(execFile)` rejects with an error that carries `code`, `signal`, `stdout` and `stderr`; with `spawn` you read the `exit` event and decide. Upstream reports the exit code as a value and leaves the decision to the caller; the recipe turns it into a `CommandFailed` failure, because that is what almost every caller wants. Keep the value form with `settle(op)` or by reading `exit` yourself.
- Output limits: `execFile` buffers up to `maxBuffer` (1 MiB by default) and then kills the child; for large output use `spawn` and stream.
- Q-C30-01 (open, user-owned: package-or-recipe, H1 §6): does the process-main recipe (`airlocks/main.ts`) ship a process helper, say `exec(file, args, options)` returning `Op<{ stdout: string; stderr: string }, CommandFailed, {}>`, with the op's `signal` wired to the child (kill signal, then a forced kill after a delay), a typed non-zero-exit failure and a line-stream variant; or is the documented way a recipe on `node:child_process` (`promisify(execFile)` and `spawn`) or `execa` lifted with `airlock`? Working assumption in every row: recipe, no helper. Sub-question: if a helper ships, do Bun (`Bun.spawn`) and Deno (`Deno.Command`) get the same helper in their recipes?

---
<!-- file: api/packages/effect/process/CommandLine.md -->

# packages/effect/process/CommandLine → better-effect

Upstream purpose: String-level helpers for command lines: quote one argument or join a program and its arguments so that a POSIX shell, PowerShell or the Windows C runtime reads them back as the same words; render a command for logs with secrets replaced by a placeholder and control characters escaped; and build an argument list from a template literal in which each interpolation is one argument (or several, for an array).

Module disposition: platform → no command line at all: `spawn(file, args)` takes an array and the operating system passes each element as one argument; `shell-quote` for the cases where a shell string is unavoidable

Package fate: see package summary (`process/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Format` | type | `not-needed` | Nothing to choose: with `shell: false` there is no shell syntax between you and the program | POSIX quoting when you need it: `shell-quote`. PowerShell and `cmd.exe` quoting: avoid by running the program directly, or pass a script file and arguments (`spawn('pwsh', ['-File', 'task.ps1', arg])`) |
| `Word` | type | `platform` | `string`; a secret is `reveal(token)` at the `spawn` call and nowhere else | `Redacted<string>` and `reveal` are the `@better-effect/config` proposal (C11). For logs, print the command without the secret positions, see `display` |
| `TemplateExpressionItem` | type | `platform` | `String(value)` in the array: `['--retries', String(n), '--verbose']` | Numbers and booleans are stringified by you, visibly |
| `TemplateExpression` | type | `platform` | `['add', ...files]` | An array interpolation is a spread |
| `CommandLineError` | class | `not-needed` | Nothing to catch: `spawn` throws synchronously on an invalid argument (for example a NUL byte), which is a programming error and a defect (DL-27) | Upstream returns this for words that cannot be represented in the chosen shell syntax. Without a shell there is nothing unrepresentable except NUL |
| `quote` | const | `platform` | Do not quote: `spawn('grep', [pattern, file])`. When a shell string is required: `quote([pattern])` from `shell-quote` | POSIX only. For a remote shell: `spawn('ssh', [host, quote(['ls', dir])])` |
| `join` | const | `platform` | `spawn(file, args)`; as one POSIX string: `quote([file, ...args])` from `shell-quote` | Windows note: Node quotes arguments for the C runtime itself; `.cmd` / `.bat` files need `shell: true` and are the one place to be careful |
| `display` | const | `platform` | `const shown = [file, ...args].map((a) => (/^[\w@+:,./-]+$/.test(a) ? a : JSON.stringify(a))).join(' ')` | For logs and error messages only, never for execution. Redaction: build `shown` from a copy where secret positions hold `'<redacted>'`. `JSON.stringify` also escapes control characters |
| `template` | const | `platform` | `const args = ['commit', '-m', message, ...files]`; with execa: `` execa`git commit -m ${message} ${files}` `` | A template literal that yields an argument array is execa's tagged template; the array literal is the platform spelling |

## You already have this

A quoting library for three shells. The safest way to quote an argument is still to never hand it to a shell.

**The platform already does it** (`platform`, 7)

- `CommandLine.Word` → `string`; a secret is `reveal(token)` at the `spawn` call and nowhere else
- `CommandLine.TemplateExpressionItem` → `String(value)` in the array: `['--retries', String(n), '--verbose']`
- `CommandLine.TemplateExpression` → `['add', ...files]`
- `CommandLine.quote` → Do not quote: `spawn('grep', [pattern, file])`. When a shell string is required: `quote([pattern])` from `shell-quote`
- `CommandLine.join` → `spawn(file, args)`; as one POSIX string: `quote([file, ...args])` from `shell-quote`
- `CommandLine.display` → `const shown = [file, ...args].map((a) => (/^[\w@+:,./-]+$/.test(a) ? a : JSON.stringify(a))).join(' ')`
- `CommandLine.template` → `const args = ['commit', '-m', message, ...files]`; with execa: `` execa`git commit -m ${message} ${files}` ``

**The concept is gone; write this instead** (`not-needed`, 2)

- `CommandLine.Format` → Nothing to choose: with `shell: false` there is no shell syntax between you and the program
- `CommandLine.CommandLineError` → Nothing to catch: `spawn` throws synchronously on an invalid argument (for example a NUL byte), which is a programming error and a defect (DL-27)

## Use these instead

- [shell-quote](https://www.npmjs.com/package/shell-quote): quote an argument array into one POSIX shell string, and parse one back. Fits because: for the rare case where a shell string is unavoidable (`ssh host "<command>"`, a log line someone will paste); plain functions on arrays; MIT.
- [execa](https://www.npmjs.com/package/execa): process execution with a promise API: template strings, piping between processes, line iteration, `cancelSignal`, `forceKillAfterDelay`. Fits because: takes an `AbortSignal`, so `airlock({ classify: toCommandFailed })((signal) => execa(file, args, { cancelSignal: signal }))` is the whole integration; arguments are an array, so nothing is quoted; MIT.

## Notes and gaps

- The security property upstream documents (each interpolation is exactly one argument) is what an argument array gives by construction. Nothing in better-effect builds a shell string.
- No PowerShell or `cmd.exe` quoting library is recommended: we found none that is both maintained and permissively licensed, and the argument-array route does not need one.

---
<!-- file: api/packages/effect/process/index.md -->

# packages/effect/process/index → better-effect

Upstream purpose: Barrel of upstream's process package (`effect/unstable/process`): a command description that is also an effect (`ChildProcess`), the service that actually spawns it plus the handle of a running process (`ChildProcessSpawner`), and helpers that quote arguments into a shell command line (`CommandLine`).

Module disposition: platform → `node:child_process` (`spawn`, `execFile`) called inside an op with the op's `signal`, lifted with `airlock`; `execa` when you want templates, pipes and line iteration ready-made

Package fate: not needed as a package: there is no `@better-effect/process`. Running a program is `node:child_process` (or `Bun.spawn`, `Deno.Command`) called from an op, with the op's `signal` passed to `spawn`; failures become a `NamedError` value through `airlock`. Whether the process-main recipe (`airlocks/main.ts`) adds a helper on top is Q-C30-01 (user-owned); the working assumption is a recipe

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ChildProcess` | namespace-re-export | `platform` | `const child = spawn('git', ['status', '--short'], { signal })`; one-shot: `const { stdout } = await execFileP('git', ['rev-parse', 'HEAD'], { signal })` | See `process/ChildProcess`. `spawn`, `execFile` from `node:child_process`; `promisify` from `node:util`; `once` from `node:events` |
| `ChildProcessSpawner` | namespace-re-export | `platform` | The `ChildProcess` object `spawn` returns: `child.pid`, `child.stdout`, `child.kill()`, `await once(child, 'exit')` | See `process/ChildProcessSpawner`. Whether a recipe helper exists is Q-C30-01 |
| `CommandLine` | namespace-re-export | `platform` | Nothing to quote: `spawn(file, ['--message', userText])` passes each array element as one argument | See `process/CommandLine`. `shell-quote` only when a shell string is unavoidable |

## You already have this

Three modules to describe, spawn and quote `git status`. The runtime has had `spawn(file, args)` for a while, and an argument array needs no quoting.

**The platform already does it** (`platform`, 3)

- `process.ChildProcess` → `const child = spawn('git', ['status', '--short'], { signal })`; one-shot: `const { stdout } = await execFileP('git', ['rev-parse', 'HEAD'], { signal })`
- `process.ChildProcessSpawner` → The `ChildProcess` object `spawn` returns: `child.pid`, `child.stdout`, `child.kill()`, `await once(child, 'exit')`
- `process.CommandLine` → Nothing to quote: `spawn(file, ['--message', userText])` passes each array element as one argument

## Use these instead

- [execa](https://www.npmjs.com/package/execa): process execution with a promise API: template strings, piping between processes, line iteration, `cancelSignal`, `forceKillAfterDelay`. Fits because: takes an `AbortSignal`, so `airlock({ classify: toCommandFailed })((signal) => execa(file, args, { cancelSignal: signal }))` is the whole integration; arguments are an array, so nothing is quoted; MIT.
- [tinyexec](https://www.npmjs.com/package/tinyexec): a very small `spawn` wrapper: `await x(file, args)` gives `{ stdout, stderr, exitCode }`, and the result is async-iterable by line. Fits because: accepts `signal` and `timeout`, no dependencies worth mentioning; enough for build scripts and CLIs; MIT.
- [nano-spawn](https://www.npmjs.com/package/nano-spawn): minimal promise-based `spawn` with good error messages and line iteration. Fits because: a thin layer over `node:child_process`, so every `spawn` option (including `signal`) passes through; MIT.

## Notes and gaps

- Package fate: not needed as a package: there is no `@better-effect/process`. Running a program is `node:child_process` (or `Bun.spawn`, `Deno.Command`) called from an op, with the op's `signal` passed to `spawn`; failures become a `NamedError` value through `airlock`. Whether the process-main recipe (`airlocks/main.ts`) adds a helper on top is Q-C30-01 (user-owned); the working assumption is a recipe.
- Q-C30-01 (open, user-owned: package-or-recipe, H1 §6): does the process-main recipe (`airlocks/main.ts`) ship a process helper, say `exec(file, args, options)` returning `Op<{ stdout: string; stderr: string }, CommandFailed, {}>`, with the op's `signal` wired to the child (kill signal, then a forced kill after a delay), a typed non-zero-exit failure and a line-stream variant; or is the documented way a recipe on `node:child_process` (`promisify(execFile)` and `spawn`) or `execa` lifted with `airlock`? Working assumption in every row: recipe, no helper. Sub-question: if a helper ships, do Bun (`Bun.spawn`) and Deno (`Deno.Command`) get the same helper in their recipes?
- Coherence with earlier batches: `Stdio` and `Terminal` are `platform` (C11/C12), `FileSystem` and `Path` are `platform` (C09/C10); process spawning follows the same line. Typed failures for Node built-ins are the same question family as Q-C09-03 (adapter-node `FsError`).
- Docs: section "Running other programs (upstream `ChildProcess`)" in the page "Files, paths and terminals: use the runtime".
- Runtimes without processes (browsers, Cloudflare Workers) have no equivalent, upstream or here.

---
<!-- file: api/packages/effect/protobuf/ProtobufDescriptor.md -->

# packages/effect/protobuf/ProtobufDescriptor → better-effect

Upstream purpose: The resolved, linked form of `.proto` files: file, message, field (singular, list or map), oneof, enum, enum value, extension, service and method descriptors with edition features already applied (field presence, packed encoding, 64-bit JavaScript representation, UTF-8 validation, delimited messages, open or closed enums), and a registry that finds them by fully-qualified name. Two constructors build the registry: from `FileDescriptorProto` values in any order, or from the bytes of a compiled descriptor set. Also re-exports the `descriptor.proto` module.

Module disposition: out-of-scope → the `Desc*` types and `createFileRegistry` of `@bufbuild/protobuf`; generated code already carries its descriptors (`OrderSchema` is a `DescMessage`)

Package fate: see package summary (`protobuf/index`)

## Exports (25)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EditionName` | type | `out-of-scope` | `file.edition` (`Edition.EDITION_PROTO3`, `Edition.EDITION_2023`, …; `Edition` from `@bufbuild/protobuf/wkt`) | An enum value on `DescFile`, not a string. Supported range: `minimumEdition` / `maximumEdition` from `@bufbuild/protobuf` |
| `ScalarType` | type | `out-of-scope` | `field.scalar === ScalarType.INT64` (`ScalarType` from `@bufbuild/protobuf`) | An enum with the same fifteen members as upstream's string union |
| `JsType` | type | `out-of-scope` | `field.longAsString` (`true` when the field is declared `[jstype = JS_STRING]`); otherwise 64-bit values are `bigint` | Protobuf-ES has two representations (bigint, string); upstream's `number` option has no counterpart, convert with `Number(value)` where the range is known to be safe |
| `Presence` | type | `out-of-scope` | `field.presence === FeatureSet_FieldPresence.EXPLICIT` (`IMPLICIT`, `LEGACY_REQUIRED`) | `FeatureSet_FieldPresence` from `@bufbuild/protobuf/wkt` |
| `FileDescriptor` | interface | `out-of-scope` | `DescFile`: `file.name`, `file.edition`, `file.dependencies`, `file.messages`, `file.enums`, `file.extensions`, `file.services`, `file.proto` | Type from `@bufbuild/protobuf`. The package name is `file.proto.package` |
| `MessageDescriptor` | interface | `out-of-scope` | `DescMessage`: `msg.typeName`, `msg.name`, `msg.file`, `msg.parent`, `msg.fields`, `msg.oneofs`, `msg.nestedMessages`, `msg.nestedEnums`, `msg.nestedExtensions`, `msg.proto` | Generated `OrderSchema` is one. Message-set wire format: `msg.proto.options?.messageSetWireFormat` |
| `FieldDescriptor` | type | `out-of-scope` | `DescField`, narrowed with `switch (field.fieldKind) { case 'scalar': … case 'enum': … case 'message': … case 'list': … case 'map': … }` | One discriminant (`fieldKind`) where upstream has `kind` plus a nested value type |
| `SingularFieldDescriptor` | interface | `out-of-scope` | `field.fieldKind === 'scalar' \|\| field.fieldKind === 'enum' \|\| field.fieldKind === 'message'`, then `field.presence` | The three singular kinds |
| `ListFieldDescriptor` | interface | `out-of-scope` | `if (field.fieldKind === 'list') { field.listKind; field.packed }` | `listKind` is `'scalar' \| 'enum' \| 'message'` |
| `MapFieldDescriptor` | interface | `out-of-scope` | `if (field.fieldKind === 'map') { field.mapKey; field.mapKind }` | `mapKey` is the key's `ScalarType` |
| `ValueType` | type | `out-of-scope` | `field.scalar`, `field.enum` or `field.message`, selected by `fieldKind` / `listKind` / `mapKind` | No separate value-type object; the three properties live on the field |
| `ScalarValueType` | interface | `out-of-scope` | `field.scalar` with `field.longAsString` | UTF-8 validation is a resolved feature of the file's edition; Protobuf-ES applies it when reading strings |
| `EnumValueType` | interface | `out-of-scope` | `field.enum` (a `DescEnum`) | Values are numbers at run time, as upstream |
| `MessageValueType` | interface | `out-of-scope` | `field.message` (a `DescMessage`) and `field.delimitedEncoding` | `delimitedEncoding` is the group-style encoding flag |
| `OneofDescriptor` | interface | `out-of-scope` | `DescOneof`: `oneof.name`, `oneof.parent`, `oneof.fields` | Synthetic oneofs of proto3 `optional` fields are not listed, same as upstream |
| `EnumDescriptor` | interface | `out-of-scope` | `DescEnum`: `e.typeName`, `e.values`, `e.open` | Generated `StatusSchema` is one |
| `EnumValueDescriptor` | interface | `out-of-scope` | `DescEnumValue`: `value.name`, `value.number`, `value.parent` | Lookup by number: `e.value[1]` |
| `ExtensionDescriptor` | interface | `out-of-scope` | `DescExtension`: `ext.typeName`, `ext.extendee`, `ext.number`, `ext.fieldKind` | In Protobuf-ES the extension is itself field-shaped; there is no nested `field` |
| `ServiceDescriptor` | interface | `out-of-scope` | `DescService`: `svc.typeName`, `svc.methods`, `svc.method.getOrder` | What `@connectrpc/connect` clients and servers are built from |
| `MethodDescriptor` | interface | `out-of-scope` | `DescMethod`: `m.input`, `m.output`, `m.methodKind` (`'unary' \| 'server_streaming' \| 'client_streaming' \| 'bidi_streaming'`), `m.idempotency` | One `methodKind` where upstream has two booleans |
| `Registry` | interface | `out-of-scope` | `FileRegistry`: `registry.getMessage(name)`, `getEnum`, `getService`, `getExtension`, `getExtensionFor(extendee, number)`, `getFile(fileName)`, `registry.files` | `getExtensionFor` takes the extendee descriptor where upstream's `findExtension` takes its name |
| `ProtobufDescriptorError` | class | `out-of-scope` | `try { return createFileRegistry(set) } catch (cause) { return fail(new BadDescriptorSet({ cause })) }` with `class BadDescriptorSet extends NamedError('BadDescriptorSet')<{ cause: unknown }> {}` | Upstream returns a `Result`; Protobuf-ES throws. If the set ships with your build, let it throw: a broken build artefact is a defect (DL-27) |
| `make` | const | `out-of-scope` | `createFileRegistry(set)` for a `FileDescriptorSet`; for one file plus a resolver: `createFileRegistry(fileProto, (name) => byName.get(name))` | The set form accepts files in any order, like upstream |
| `fromFileDescriptorSet` | const | `out-of-scope` | `const registry = createFileRegistry(fromBinary(FileDescriptorSetSchema, await readFile('set.binpb')))` | Produce the file with `buf build -o set.binpb` or `protoc --descriptor_set_out`. `readFile` from `node:fs/promises` |
| `*` | star-re-export | `out-of-scope` | `import { FileDescriptorProtoSchema, FieldDescriptorProto_Type, type DescriptorProto } from '@bufbuild/protobuf/wkt'` | The star re-export of `ProtobufDescriptorProto`: see that module, every name maps one to one |

## You already have this

Twenty descriptor interfaces, each with a `name`. Protobuf-ES calls the same things `DescMessage` and `DescField` and resolves editions for a living.

**Not our product area; write this instead** (`out-of-scope`, 25)

- `ProtobufDescriptor.EditionName` → `file.edition` (`Edition.EDITION_PROTO3`, `Edition.EDITION_2023`, …; `Edition` from `@bufbuild/protobuf/wkt`)
- `ProtobufDescriptor.ScalarType` → `field.scalar === ScalarType.INT64` (`ScalarType` from `@bufbuild/protobuf`)
- `ProtobufDescriptor.JsType` → `field.longAsString` (`true` when the field is declared `[jstype = JS_STRING]`); otherwise 64-bit values are `bigint`
- `ProtobufDescriptor.Presence` → `field.presence === FeatureSet_FieldPresence.EXPLICIT` (`IMPLICIT`, `LEGACY_REQUIRED`)
- `ProtobufDescriptor.FileDescriptor` → `DescFile`: `file.name`, `file.edition`, `file.dependencies`, `file.messages`, `file.enums`, `file.extensions`, `file.services`, `file.proto`
- `ProtobufDescriptor.MessageDescriptor` → `DescMessage`: `msg.typeName`, `msg.name`, `msg.file`, `msg.parent`, `msg.fields`, `msg.oneofs`, `msg.nestedMessages`, `msg.nestedEnums`, `msg.nestedExtensions`, `msg.proto`
- `ProtobufDescriptor.FieldDescriptor` → `DescField`, narrowed with `switch (field.fieldKind) { case 'scalar': … case 'enum': … case 'message': … case 'list': … case 'map': … }`
- `ProtobufDescriptor.SingularFieldDescriptor` → `field.fieldKind === 'scalar' || field.fieldKind === 'enum' || field.fieldKind === 'message'`, then `field.presence`
- `ProtobufDescriptor.ListFieldDescriptor` → `if (field.fieldKind === 'list') { field.listKind; field.packed }`
- `ProtobufDescriptor.MapFieldDescriptor` → `if (field.fieldKind === 'map') { field.mapKey; field.mapKind }`
- `ProtobufDescriptor.ValueType` → `field.scalar`, `field.enum` or `field.message`, selected by `fieldKind` / `listKind` / `mapKind`
- `ProtobufDescriptor.ScalarValueType` → `field.scalar` with `field.longAsString`
- `ProtobufDescriptor.EnumValueType` → `field.enum` (a `DescEnum`)
- `ProtobufDescriptor.MessageValueType` → `field.message` (a `DescMessage`) and `field.delimitedEncoding`
- `ProtobufDescriptor.OneofDescriptor` → `DescOneof`: `oneof.name`, `oneof.parent`, `oneof.fields`
- `ProtobufDescriptor.EnumDescriptor` → `DescEnum`: `e.typeName`, `e.values`, `e.open`
- `ProtobufDescriptor.EnumValueDescriptor` → `DescEnumValue`: `value.name`, `value.number`, `value.parent`
- `ProtobufDescriptor.ExtensionDescriptor` → `DescExtension`: `ext.typeName`, `ext.extendee`, `ext.number`, `ext.fieldKind`
- `ProtobufDescriptor.ServiceDescriptor` → `DescService`: `svc.typeName`, `svc.methods`, `svc.method.getOrder`
- `ProtobufDescriptor.MethodDescriptor` → `DescMethod`: `m.input`, `m.output`, `m.methodKind` (`'unary' | 'server_streaming' | 'client_streaming' | 'bidi_streaming'`), `m.idempotency`
- `ProtobufDescriptor.Registry` → `FileRegistry`: `registry.getMessage(name)`, `getEnum`, `getService`, `getExtension`, `getExtensionFor(extendee, number)`, `getFile(fileName)`, `registry.files`
- `ProtobufDescriptor.ProtobufDescriptorError` → `try { return createFileRegistry(set) } catch (cause) { return fail(new BadDescriptorSet({ cause })) }` with `class BadDescriptorSet extends NamedError('BadDescriptorSet')<{ cause: unknown }> {}`
- `ProtobufDescriptor.make` → `createFileRegistry(set)` for a `FileDescriptorSet`; for one file plus a resolver: `createFileRegistry(fileProto, (name) => byName.get(name))`
- `ProtobufDescriptor.fromFileDescriptorSet` → `const registry = createFileRegistry(fromBinary(FileDescriptorSetSchema, await readFile('set.binpb')))`
- `ProtobufDescriptor.*` → `import { FileDescriptorProtoSchema, FieldDescriptorProto_Type, type DescriptorProto } from '@bufbuild/protobuf/wkt'`

## Use these instead

- [@bufbuild/protobuf](https://www.npmjs.com/package/@bufbuild/protobuf): the Protobuf runtime for TypeScript (Protobuf-ES): `create`, `toBinary`, `fromBinary`, JSON mapping, descriptors, registries, extensions, a wire-format reader and writer. Fits because: plain data messages and plain functions, descriptors as ordinary objects, conformance-tested against all editions; errors are thrown, so one `try`/`catch` turns them into a `NamedError` failure; Apache-2.0 (with BSD-3-Clause parts).
- [@bufbuild/protoc-gen-es](https://www.npmjs.com/package/@bufbuild/protoc-gen-es): the code generator that turns `.proto` files into typed TypeScript schemas (`UserSchema`, `type User`). Fits because: build-time only; the output is plain TypeScript with no runtime other than `@bufbuild/protobuf`; Apache-2.0.
- [@bufbuild/buf](https://www.npmjs.com/package/@bufbuild/buf): the `buf` CLI: compile, lint, detect breaking changes, run generators, build descriptor sets (`buf build -o set.binpb`). Fits because: a dev dependency that replaces a hand-installed `protoc`; Apache-2.0.

## Notes and gaps

- Most applications never touch descriptors: generated code (`protoc-gen-es`) exports a typed schema per message and `create` / `toBinary` / `fromBinary` take it. Registries matter for dynamic cases (gateways, schema registries, reflection, `google.protobuf.Any`).
- Dynamic messages work without generated code: `const Order = registry.getMessage('shop.v1.Order'); if (Order) { const msg = fromBinary(Order, bytes) }`, with field access through `reflect(Order, msg)` from `@bufbuild/protobuf/reflect`.
- Error mapping (C17 convention): bytes from outside are untrusted input, so a decode failure is a typed failure, `try { return fromBinary(OrderSchema, bytes) } catch (cause) { return fail(new BadMessage({ cause })) }`; a descriptor that does not resolve at start-up is a defect (DL-27).
- Replacement names were checked against the type definitions of `@bufbuild/protobuf` 2.17.0 (entry points `@bufbuild/protobuf`, `/wkt`, `/wire`, `/reflect`).

---
<!-- file: api/packages/effect/protobuf/ProtobufDescriptorProto.md -->

# packages/effect/protobuf/ProtobufDescriptorProto → better-effect

Upstream purpose: The contents of `google/protobuf/descriptor.proto` as TypeScript: for each of its messages an interface and a resolved message descriptor, for each of its enums a constant object and a value type, plus the resolved file descriptor itself. This is the schema in which `.proto` files describe themselves (files, messages, fields, enums, services, options, editions feature sets, source and generated-code info).

Module disposition: out-of-scope → the same names from `@bufbuild/protobuf/wkt`: message types as types, their descriptors with a `Schema` suffix, enums as enums

Package fate: see package summary (`protobuf/index`)

## Exports (113)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `descriptorFile` | const | `out-of-scope` | `file_google_protobuf_descriptor` from `@bufbuild/protobuf/wkt` | The resolved `DescFile` of `google/protobuf/descriptor.proto` |
| `FileDescriptorSet` | interface | `out-of-scope` | `import type { FileDescriptorSet } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FileDescriptorSetSchema, { … })` |
| `FileDescriptorSet` | const | `out-of-scope` | `FileDescriptorSetSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FileDescriptorProto` | interface | `out-of-scope` | `import type { FileDescriptorProto } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FileDescriptorProtoSchema, { … })` |
| `FileDescriptorProto` | const | `out-of-scope` | `FileDescriptorProtoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `DescriptorProto` | interface | `out-of-scope` | `import type { DescriptorProto } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(DescriptorProtoSchema, { … })` |
| `DescriptorProto` | const | `out-of-scope` | `DescriptorProtoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `DescriptorProto_ExtensionRange` | interface | `out-of-scope` | `import type { DescriptorProto_ExtensionRange } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(DescriptorProto_ExtensionRangeSchema, { … })` |
| `DescriptorProto_ExtensionRange` | const | `out-of-scope` | `DescriptorProto_ExtensionRangeSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `DescriptorProto_ReservedRange` | interface | `out-of-scope` | `import type { DescriptorProto_ReservedRange } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(DescriptorProto_ReservedRangeSchema, { … })` |
| `DescriptorProto_ReservedRange` | const | `out-of-scope` | `DescriptorProto_ReservedRangeSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `ExtensionRangeOptions` | interface | `out-of-scope` | `import type { ExtensionRangeOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(ExtensionRangeOptionsSchema, { … })` |
| `ExtensionRangeOptions` | const | `out-of-scope` | `ExtensionRangeOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `ExtensionRangeOptions_Declaration` | interface | `out-of-scope` | `import type { ExtensionRangeOptions_Declaration } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(ExtensionRangeOptions_DeclarationSchema, { … })` |
| `ExtensionRangeOptions_Declaration` | const | `out-of-scope` | `ExtensionRangeOptions_DeclarationSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `ExtensionRangeOptions_VerificationState` | const | `out-of-scope` | `ExtensionRangeOptions_VerificationState` from `@bufbuild/protobuf/wkt` (members such as `ExtensionRangeOptions_VerificationState.UNVERIFIED`) | Enum of `descriptor.proto`, same name. Its descriptor is `ExtensionRangeOptions_VerificationStateSchema` |
| `ExtensionRangeOptions_VerificationState` | type | `out-of-scope` | `ExtensionRangeOptions_VerificationState` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FieldDescriptorProto` | interface | `out-of-scope` | `import type { FieldDescriptorProto } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FieldDescriptorProtoSchema, { … })` |
| `FieldDescriptorProto` | const | `out-of-scope` | `FieldDescriptorProtoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FieldDescriptorProto_Type` | const | `out-of-scope` | `FieldDescriptorProto_Type` from `@bufbuild/protobuf/wkt` (members such as `FieldDescriptorProto_Type.STRING`) | Enum of `descriptor.proto`, same name. Its descriptor is `FieldDescriptorProto_TypeSchema` |
| `FieldDescriptorProto_Type` | type | `out-of-scope` | `FieldDescriptorProto_Type` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FieldDescriptorProto_Label` | const | `out-of-scope` | `FieldDescriptorProto_Label` from `@bufbuild/protobuf/wkt` (members such as `FieldDescriptorProto_Label.REPEATED`) | Enum of `descriptor.proto`, same name. Its descriptor is `FieldDescriptorProto_LabelSchema` |
| `FieldDescriptorProto_Label` | type | `out-of-scope` | `FieldDescriptorProto_Label` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `OneofDescriptorProto` | interface | `out-of-scope` | `import type { OneofDescriptorProto } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(OneofDescriptorProtoSchema, { … })` |
| `OneofDescriptorProto` | const | `out-of-scope` | `OneofDescriptorProtoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `EnumDescriptorProto` | interface | `out-of-scope` | `import type { EnumDescriptorProto } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(EnumDescriptorProtoSchema, { … })` |
| `EnumDescriptorProto` | const | `out-of-scope` | `EnumDescriptorProtoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `EnumDescriptorProto_EnumReservedRange` | interface | `out-of-scope` | `import type { EnumDescriptorProto_EnumReservedRange } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(EnumDescriptorProto_EnumReservedRangeSchema, { … })` |
| `EnumDescriptorProto_EnumReservedRange` | const | `out-of-scope` | `EnumDescriptorProto_EnumReservedRangeSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `EnumValueDescriptorProto` | interface | `out-of-scope` | `import type { EnumValueDescriptorProto } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(EnumValueDescriptorProtoSchema, { … })` |
| `EnumValueDescriptorProto` | const | `out-of-scope` | `EnumValueDescriptorProtoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `ServiceDescriptorProto` | interface | `out-of-scope` | `import type { ServiceDescriptorProto } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(ServiceDescriptorProtoSchema, { … })` |
| `ServiceDescriptorProto` | const | `out-of-scope` | `ServiceDescriptorProtoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `MethodDescriptorProto` | interface | `out-of-scope` | `import type { MethodDescriptorProto } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(MethodDescriptorProtoSchema, { … })` |
| `MethodDescriptorProto` | const | `out-of-scope` | `MethodDescriptorProtoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FileOptions` | interface | `out-of-scope` | `import type { FileOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FileOptionsSchema, { … })` |
| `FileOptions` | const | `out-of-scope` | `FileOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FileOptions_OptimizeMode` | const | `out-of-scope` | `FileOptions_OptimizeMode` from `@bufbuild/protobuf/wkt` (members such as `FileOptions_OptimizeMode.SPEED`) | Enum of `descriptor.proto`, same name. Its descriptor is `FileOptions_OptimizeModeSchema` |
| `FileOptions_OptimizeMode` | type | `out-of-scope` | `FileOptions_OptimizeMode` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `MessageOptions` | interface | `out-of-scope` | `import type { MessageOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(MessageOptionsSchema, { … })` |
| `MessageOptions` | const | `out-of-scope` | `MessageOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FieldOptions` | interface | `out-of-scope` | `import type { FieldOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FieldOptionsSchema, { … })` |
| `FieldOptions` | const | `out-of-scope` | `FieldOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FieldOptions_EditionDefault` | interface | `out-of-scope` | `import type { FieldOptions_EditionDefault } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FieldOptions_EditionDefaultSchema, { … })` |
| `FieldOptions_EditionDefault` | const | `out-of-scope` | `FieldOptions_EditionDefaultSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FieldOptions_FeatureSupport` | interface | `out-of-scope` | `import type { FieldOptions_FeatureSupport } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FieldOptions_FeatureSupportSchema, { … })` |
| `FieldOptions_FeatureSupport` | const | `out-of-scope` | `FieldOptions_FeatureSupportSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FieldOptions_CType` | const | `out-of-scope` | `FieldOptions_CType` from `@bufbuild/protobuf/wkt` (members such as `FieldOptions_CType.STRING`) | Enum of `descriptor.proto`, same name. Its descriptor is `FieldOptions_CTypeSchema` |
| `FieldOptions_CType` | type | `out-of-scope` | `FieldOptions_CType` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FieldOptions_JSType` | const | `out-of-scope` | `FieldOptions_JSType` from `@bufbuild/protobuf/wkt` (members such as `FieldOptions_JSType.JS_STRING`) | Enum of `descriptor.proto`, same name. Its descriptor is `FieldOptions_JSTypeSchema` |
| `FieldOptions_JSType` | type | `out-of-scope` | `FieldOptions_JSType` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FieldOptions_OptionRetention` | const | `out-of-scope` | `FieldOptions_OptionRetention` from `@bufbuild/protobuf/wkt` (members such as `FieldOptions_OptionRetention.RETENTION_SOURCE`) | Enum of `descriptor.proto`, same name. Its descriptor is `FieldOptions_OptionRetentionSchema` |
| `FieldOptions_OptionRetention` | type | `out-of-scope` | `FieldOptions_OptionRetention` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FieldOptions_OptionTargetType` | const | `out-of-scope` | `FieldOptions_OptionTargetType` from `@bufbuild/protobuf/wkt` (members such as `FieldOptions_OptionTargetType.TARGET_TYPE_FIELD`) | Enum of `descriptor.proto`, same name. Its descriptor is `FieldOptions_OptionTargetTypeSchema` |
| `FieldOptions_OptionTargetType` | type | `out-of-scope` | `FieldOptions_OptionTargetType` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `OneofOptions` | interface | `out-of-scope` | `import type { OneofOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(OneofOptionsSchema, { … })` |
| `OneofOptions` | const | `out-of-scope` | `OneofOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `EnumOptions` | interface | `out-of-scope` | `import type { EnumOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(EnumOptionsSchema, { … })` |
| `EnumOptions` | const | `out-of-scope` | `EnumOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `EnumValueOptions` | interface | `out-of-scope` | `import type { EnumValueOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(EnumValueOptionsSchema, { … })` |
| `EnumValueOptions` | const | `out-of-scope` | `EnumValueOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `ServiceOptions` | interface | `out-of-scope` | `import type { ServiceOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(ServiceOptionsSchema, { … })` |
| `ServiceOptions` | const | `out-of-scope` | `ServiceOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `MethodOptions` | interface | `out-of-scope` | `import type { MethodOptions } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(MethodOptionsSchema, { … })` |
| `MethodOptions` | const | `out-of-scope` | `MethodOptionsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `MethodOptions_IdempotencyLevel` | const | `out-of-scope` | `MethodOptions_IdempotencyLevel` from `@bufbuild/protobuf/wkt` (members such as `MethodOptions_IdempotencyLevel.NO_SIDE_EFFECTS`) | Enum of `descriptor.proto`, same name. Its descriptor is `MethodOptions_IdempotencyLevelSchema` |
| `MethodOptions_IdempotencyLevel` | type | `out-of-scope` | `MethodOptions_IdempotencyLevel` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `UninterpretedOption` | interface | `out-of-scope` | `import type { UninterpretedOption } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(UninterpretedOptionSchema, { … })` |
| `UninterpretedOption` | const | `out-of-scope` | `UninterpretedOptionSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `UninterpretedOption_NamePart` | interface | `out-of-scope` | `import type { UninterpretedOption_NamePart } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(UninterpretedOption_NamePartSchema, { … })` |
| `UninterpretedOption_NamePart` | const | `out-of-scope` | `UninterpretedOption_NamePartSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FeatureSet` | interface | `out-of-scope` | `import type { FeatureSet } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FeatureSetSchema, { … })` |
| `FeatureSet` | const | `out-of-scope` | `FeatureSetSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FeatureSet_VisibilityFeature` | interface | `out-of-scope` | `import type { FeatureSet_VisibilityFeature } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FeatureSet_VisibilityFeatureSchema, { … })` |
| `FeatureSet_VisibilityFeature` | const | `out-of-scope` | `FeatureSet_VisibilityFeatureSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FeatureSet_VisibilityFeature_DefaultSymbolVisibility` | const | `out-of-scope` | `FeatureSet_VisibilityFeature_DefaultSymbolVisibility` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_VisibilityFeature_DefaultSymbolVisibility.EXPORT_ALL`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_VisibilityFeature_DefaultSymbolVisibilitySchema` |
| `FeatureSet_VisibilityFeature_DefaultSymbolVisibility` | type | `out-of-scope` | `FeatureSet_VisibilityFeature_DefaultSymbolVisibility` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSet_ProtoLimitsFeature` | interface | `out-of-scope` | `import type { FeatureSet_ProtoLimitsFeature } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FeatureSet_ProtoLimitsFeatureSchema, { … })` |
| `FeatureSet_ProtoLimitsFeature` | const | `out-of-scope` | `FeatureSet_ProtoLimitsFeatureSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FeatureSet_ProtoLimitsFeature_EnforceProtoLimits` | const | `out-of-scope` | `FeatureSet_ProtoLimitsFeature_EnforceProtoLimits` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_ProtoLimitsFeature_EnforceProtoLimits.LEGACY_NO_EXPLICIT_LIMITS`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_ProtoLimitsFeature_EnforceProtoLimitsSchema` |
| `FeatureSet_ProtoLimitsFeature_EnforceProtoLimits` | type | `out-of-scope` | `FeatureSet_ProtoLimitsFeature_EnforceProtoLimits` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSet_FieldPresence` | const | `out-of-scope` | `FeatureSet_FieldPresence` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_FieldPresence.EXPLICIT`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_FieldPresenceSchema` |
| `FeatureSet_FieldPresence` | type | `out-of-scope` | `FeatureSet_FieldPresence` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSet_EnumType` | const | `out-of-scope` | `FeatureSet_EnumType` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_EnumType.OPEN`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_EnumTypeSchema` |
| `FeatureSet_EnumType` | type | `out-of-scope` | `FeatureSet_EnumType` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSet_RepeatedFieldEncoding` | const | `out-of-scope` | `FeatureSet_RepeatedFieldEncoding` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_RepeatedFieldEncoding.PACKED`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_RepeatedFieldEncodingSchema` |
| `FeatureSet_RepeatedFieldEncoding` | type | `out-of-scope` | `FeatureSet_RepeatedFieldEncoding` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSet_Utf8Validation` | const | `out-of-scope` | `FeatureSet_Utf8Validation` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_Utf8Validation.VERIFY`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_Utf8ValidationSchema` |
| `FeatureSet_Utf8Validation` | type | `out-of-scope` | `FeatureSet_Utf8Validation` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSet_MessageEncoding` | const | `out-of-scope` | `FeatureSet_MessageEncoding` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_MessageEncoding.DELIMITED`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_MessageEncodingSchema` |
| `FeatureSet_MessageEncoding` | type | `out-of-scope` | `FeatureSet_MessageEncoding` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSet_JsonFormat` | const | `out-of-scope` | `FeatureSet_JsonFormat` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_JsonFormat.ALLOW`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_JsonFormatSchema` |
| `FeatureSet_JsonFormat` | type | `out-of-scope` | `FeatureSet_JsonFormat` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSet_EnforceNamingStyle` | const | `out-of-scope` | `FeatureSet_EnforceNamingStyle` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_EnforceNamingStyle.STYLE2024`) | Enum of `descriptor.proto`, same name. Its descriptor is `FeatureSet_EnforceNamingStyleSchema` |
| `FeatureSet_EnforceNamingStyle` | type | `out-of-scope` | `FeatureSet_EnforceNamingStyle` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `FeatureSetDefaults` | interface | `out-of-scope` | `import type { FeatureSetDefaults } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FeatureSetDefaultsSchema, { … })` |
| `FeatureSetDefaults` | const | `out-of-scope` | `FeatureSetDefaultsSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `FeatureSetDefaults_FeatureSetEditionDefault` | interface | `out-of-scope` | `import type { FeatureSetDefaults_FeatureSetEditionDefault } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(FeatureSetDefaults_FeatureSetEditionDefaultSchema, { … })` |
| `FeatureSetDefaults_FeatureSetEditionDefault` | const | `out-of-scope` | `FeatureSetDefaults_FeatureSetEditionDefaultSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `SourceCodeInfo` | interface | `out-of-scope` | `import type { SourceCodeInfo } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(SourceCodeInfoSchema, { … })` |
| `SourceCodeInfo` | const | `out-of-scope` | `SourceCodeInfoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `SourceCodeInfo_Location` | interface | `out-of-scope` | `import type { SourceCodeInfo_Location } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(SourceCodeInfo_LocationSchema, { … })` |
| `SourceCodeInfo_Location` | const | `out-of-scope` | `SourceCodeInfo_LocationSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `GeneratedCodeInfo` | interface | `out-of-scope` | `import type { GeneratedCodeInfo } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(GeneratedCodeInfoSchema, { … })` |
| `GeneratedCodeInfo` | const | `out-of-scope` | `GeneratedCodeInfoSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `GeneratedCodeInfo_Annotation` | interface | `out-of-scope` | `import type { GeneratedCodeInfo_Annotation } from '@bufbuild/protobuf/wkt'` | Message type of `descriptor.proto`, same name; create one with `create(GeneratedCodeInfo_AnnotationSchema, { … })` |
| `GeneratedCodeInfo_Annotation` | const | `out-of-scope` | `GeneratedCodeInfo_AnnotationSchema` from `@bufbuild/protobuf/wkt` | The message descriptor (`DescMessage`); pass it to `create`, `fromBinary`, `toBinary` |
| `GeneratedCodeInfo_Annotation_Semantic` | const | `out-of-scope` | `GeneratedCodeInfo_Annotation_Semantic` from `@bufbuild/protobuf/wkt` (members such as `GeneratedCodeInfo_Annotation_Semantic.SET`) | Enum of `descriptor.proto`, same name. Its descriptor is `GeneratedCodeInfo_Annotation_SemanticSchema` |
| `GeneratedCodeInfo_Annotation_Semantic` | type | `out-of-scope` | `GeneratedCodeInfo_Annotation_Semantic` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `Edition` | const | `out-of-scope` | `Edition` from `@bufbuild/protobuf/wkt` (members such as `Edition.EDITION_2023`) | Enum of `descriptor.proto`, same name. Its descriptor is `EditionSchema` |
| `Edition` | type | `out-of-scope` | `Edition` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |
| `SymbolVisibility` | const | `out-of-scope` | `SymbolVisibility` from `@bufbuild/protobuf/wkt` (members such as `SymbolVisibility.VISIBILITY_EXPORT`) | Enum of `descriptor.proto`, same name. Its descriptor is `SymbolVisibilitySchema` |
| `SymbolVisibility` | type | `out-of-scope` | `SymbolVisibility` (the enum type) from `@bufbuild/protobuf/wkt` | In TypeScript the enum is both the value and the type, so one import covers both rows |

## You already have this

A hand-maintained transcription of Google's `descriptor.proto`, 113 exports long. Protobuf-ES generates it from the real file on every release.

**Not our product area; write this instead** (`out-of-scope`, 113)

- `ProtobufDescriptorProto.descriptorFile` → `file_google_protobuf_descriptor` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FileDescriptorSet` (interface) → `import type { FileDescriptorSet } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FileDescriptorSet` (const) → `FileDescriptorSetSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FileDescriptorProto` (interface) → `import type { FileDescriptorProto } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FileDescriptorProto` (const) → `FileDescriptorProtoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.DescriptorProto` (interface) → `import type { DescriptorProto } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.DescriptorProto` (const) → `DescriptorProtoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.DescriptorProto_ExtensionRange` (interface) → `import type { DescriptorProto_ExtensionRange } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.DescriptorProto_ExtensionRange` (const) → `DescriptorProto_ExtensionRangeSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.DescriptorProto_ReservedRange` (interface) → `import type { DescriptorProto_ReservedRange } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.DescriptorProto_ReservedRange` (const) → `DescriptorProto_ReservedRangeSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.ExtensionRangeOptions` (interface) → `import type { ExtensionRangeOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.ExtensionRangeOptions` (const) → `ExtensionRangeOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.ExtensionRangeOptions_Declaration` (interface) → `import type { ExtensionRangeOptions_Declaration } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.ExtensionRangeOptions_Declaration` (const) → `ExtensionRangeOptions_DeclarationSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.ExtensionRangeOptions_VerificationState` (const) → `ExtensionRangeOptions_VerificationState` from `@bufbuild/protobuf/wkt` (members such as `ExtensionRangeOptions_VerificationState.UNVERIFIED`)
- `ProtobufDescriptorProto.ExtensionRangeOptions_VerificationState` (type) → `ExtensionRangeOptions_VerificationState` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldDescriptorProto` (interface) → `import type { FieldDescriptorProto } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FieldDescriptorProto` (const) → `FieldDescriptorProtoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldDescriptorProto_Type` (const) → `FieldDescriptorProto_Type` from `@bufbuild/protobuf/wkt` (members such as `FieldDescriptorProto_Type.STRING`)
- `ProtobufDescriptorProto.FieldDescriptorProto_Type` (type) → `FieldDescriptorProto_Type` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldDescriptorProto_Label` (const) → `FieldDescriptorProto_Label` from `@bufbuild/protobuf/wkt` (members such as `FieldDescriptorProto_Label.REPEATED`)
- `ProtobufDescriptorProto.FieldDescriptorProto_Label` (type) → `FieldDescriptorProto_Label` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.OneofDescriptorProto` (interface) → `import type { OneofDescriptorProto } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.OneofDescriptorProto` (const) → `OneofDescriptorProtoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.EnumDescriptorProto` (interface) → `import type { EnumDescriptorProto } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.EnumDescriptorProto` (const) → `EnumDescriptorProtoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.EnumDescriptorProto_EnumReservedRange` (interface) → `import type { EnumDescriptorProto_EnumReservedRange } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.EnumDescriptorProto_EnumReservedRange` (const) → `EnumDescriptorProto_EnumReservedRangeSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.EnumValueDescriptorProto` (interface) → `import type { EnumValueDescriptorProto } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.EnumValueDescriptorProto` (const) → `EnumValueDescriptorProtoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.ServiceDescriptorProto` (interface) → `import type { ServiceDescriptorProto } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.ServiceDescriptorProto` (const) → `ServiceDescriptorProtoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.MethodDescriptorProto` (interface) → `import type { MethodDescriptorProto } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.MethodDescriptorProto` (const) → `MethodDescriptorProtoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FileOptions` (interface) → `import type { FileOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FileOptions` (const) → `FileOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FileOptions_OptimizeMode` (const) → `FileOptions_OptimizeMode` from `@bufbuild/protobuf/wkt` (members such as `FileOptions_OptimizeMode.SPEED`)
- `ProtobufDescriptorProto.FileOptions_OptimizeMode` (type) → `FileOptions_OptimizeMode` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.MessageOptions` (interface) → `import type { MessageOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.MessageOptions` (const) → `MessageOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldOptions` (interface) → `import type { FieldOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FieldOptions` (const) → `FieldOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldOptions_EditionDefault` (interface) → `import type { FieldOptions_EditionDefault } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FieldOptions_EditionDefault` (const) → `FieldOptions_EditionDefaultSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldOptions_FeatureSupport` (interface) → `import type { FieldOptions_FeatureSupport } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FieldOptions_FeatureSupport` (const) → `FieldOptions_FeatureSupportSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldOptions_CType` (const) → `FieldOptions_CType` from `@bufbuild/protobuf/wkt` (members such as `FieldOptions_CType.STRING`)
- `ProtobufDescriptorProto.FieldOptions_CType` (type) → `FieldOptions_CType` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldOptions_JSType` (const) → `FieldOptions_JSType` from `@bufbuild/protobuf/wkt` (members such as `FieldOptions_JSType.JS_STRING`)
- `ProtobufDescriptorProto.FieldOptions_JSType` (type) → `FieldOptions_JSType` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldOptions_OptionRetention` (const) → `FieldOptions_OptionRetention` from `@bufbuild/protobuf/wkt` (members such as `FieldOptions_OptionRetention.RETENTION_SOURCE`)
- `ProtobufDescriptorProto.FieldOptions_OptionRetention` (type) → `FieldOptions_OptionRetention` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FieldOptions_OptionTargetType` (const) → `FieldOptions_OptionTargetType` from `@bufbuild/protobuf/wkt` (members such as `FieldOptions_OptionTargetType.TARGET_TYPE_FIELD`)
- `ProtobufDescriptorProto.FieldOptions_OptionTargetType` (type) → `FieldOptions_OptionTargetType` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.OneofOptions` (interface) → `import type { OneofOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.OneofOptions` (const) → `OneofOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.EnumOptions` (interface) → `import type { EnumOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.EnumOptions` (const) → `EnumOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.EnumValueOptions` (interface) → `import type { EnumValueOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.EnumValueOptions` (const) → `EnumValueOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.ServiceOptions` (interface) → `import type { ServiceOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.ServiceOptions` (const) → `ServiceOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.MethodOptions` (interface) → `import type { MethodOptions } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.MethodOptions` (const) → `MethodOptionsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.MethodOptions_IdempotencyLevel` (const) → `MethodOptions_IdempotencyLevel` from `@bufbuild/protobuf/wkt` (members such as `MethodOptions_IdempotencyLevel.NO_SIDE_EFFECTS`)
- `ProtobufDescriptorProto.MethodOptions_IdempotencyLevel` (type) → `MethodOptions_IdempotencyLevel` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.UninterpretedOption` (interface) → `import type { UninterpretedOption } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.UninterpretedOption` (const) → `UninterpretedOptionSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.UninterpretedOption_NamePart` (interface) → `import type { UninterpretedOption_NamePart } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.UninterpretedOption_NamePart` (const) → `UninterpretedOption_NamePartSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet` (interface) → `import type { FeatureSet } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FeatureSet` (const) → `FeatureSetSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_VisibilityFeature` (interface) → `import type { FeatureSet_VisibilityFeature } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FeatureSet_VisibilityFeature` (const) → `FeatureSet_VisibilityFeatureSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_VisibilityFeature_DefaultSymbolVisibility` (const) → `FeatureSet_VisibilityFeature_DefaultSymbolVisibility` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_VisibilityFeature_DefaultSymbolVisibility.EXPORT_ALL`)
- `ProtobufDescriptorProto.FeatureSet_VisibilityFeature_DefaultSymbolVisibility` (type) → `FeatureSet_VisibilityFeature_DefaultSymbolVisibility` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_ProtoLimitsFeature` (interface) → `import type { FeatureSet_ProtoLimitsFeature } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FeatureSet_ProtoLimitsFeature` (const) → `FeatureSet_ProtoLimitsFeatureSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_ProtoLimitsFeature_EnforceProtoLimits` (const) → `FeatureSet_ProtoLimitsFeature_EnforceProtoLimits` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_ProtoLimitsFeature_EnforceProtoLimits.LEGACY_NO_EXPLICIT_LIMITS`)
- `ProtobufDescriptorProto.FeatureSet_ProtoLimitsFeature_EnforceProtoLimits` (type) → `FeatureSet_ProtoLimitsFeature_EnforceProtoLimits` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_FieldPresence` (const) → `FeatureSet_FieldPresence` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_FieldPresence.EXPLICIT`)
- `ProtobufDescriptorProto.FeatureSet_FieldPresence` (type) → `FeatureSet_FieldPresence` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_EnumType` (const) → `FeatureSet_EnumType` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_EnumType.OPEN`)
- `ProtobufDescriptorProto.FeatureSet_EnumType` (type) → `FeatureSet_EnumType` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_RepeatedFieldEncoding` (const) → `FeatureSet_RepeatedFieldEncoding` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_RepeatedFieldEncoding.PACKED`)
- `ProtobufDescriptorProto.FeatureSet_RepeatedFieldEncoding` (type) → `FeatureSet_RepeatedFieldEncoding` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_Utf8Validation` (const) → `FeatureSet_Utf8Validation` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_Utf8Validation.VERIFY`)
- `ProtobufDescriptorProto.FeatureSet_Utf8Validation` (type) → `FeatureSet_Utf8Validation` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_MessageEncoding` (const) → `FeatureSet_MessageEncoding` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_MessageEncoding.DELIMITED`)
- `ProtobufDescriptorProto.FeatureSet_MessageEncoding` (type) → `FeatureSet_MessageEncoding` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_JsonFormat` (const) → `FeatureSet_JsonFormat` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_JsonFormat.ALLOW`)
- `ProtobufDescriptorProto.FeatureSet_JsonFormat` (type) → `FeatureSet_JsonFormat` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSet_EnforceNamingStyle` (const) → `FeatureSet_EnforceNamingStyle` from `@bufbuild/protobuf/wkt` (members such as `FeatureSet_EnforceNamingStyle.STYLE2024`)
- `ProtobufDescriptorProto.FeatureSet_EnforceNamingStyle` (type) → `FeatureSet_EnforceNamingStyle` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSetDefaults` (interface) → `import type { FeatureSetDefaults } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FeatureSetDefaults` (const) → `FeatureSetDefaultsSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.FeatureSetDefaults_FeatureSetEditionDefault` (interface) → `import type { FeatureSetDefaults_FeatureSetEditionDefault } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.FeatureSetDefaults_FeatureSetEditionDefault` (const) → `FeatureSetDefaults_FeatureSetEditionDefaultSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.SourceCodeInfo` (interface) → `import type { SourceCodeInfo } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.SourceCodeInfo` (const) → `SourceCodeInfoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.SourceCodeInfo_Location` (interface) → `import type { SourceCodeInfo_Location } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.SourceCodeInfo_Location` (const) → `SourceCodeInfo_LocationSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.GeneratedCodeInfo` (interface) → `import type { GeneratedCodeInfo } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.GeneratedCodeInfo` (const) → `GeneratedCodeInfoSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.GeneratedCodeInfo_Annotation` (interface) → `import type { GeneratedCodeInfo_Annotation } from '@bufbuild/protobuf/wkt'`
- `ProtobufDescriptorProto.GeneratedCodeInfo_Annotation` (const) → `GeneratedCodeInfo_AnnotationSchema` from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.GeneratedCodeInfo_Annotation_Semantic` (const) → `GeneratedCodeInfo_Annotation_Semantic` from `@bufbuild/protobuf/wkt` (members such as `GeneratedCodeInfo_Annotation_Semantic.SET`)
- `ProtobufDescriptorProto.GeneratedCodeInfo_Annotation_Semantic` (type) → `GeneratedCodeInfo_Annotation_Semantic` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.Edition` (const) → `Edition` from `@bufbuild/protobuf/wkt` (members such as `Edition.EDITION_2023`)
- `ProtobufDescriptorProto.Edition` (type) → `Edition` (the enum type) from `@bufbuild/protobuf/wkt`
- `ProtobufDescriptorProto.SymbolVisibility` (const) → `SymbolVisibility` from `@bufbuild/protobuf/wkt` (members such as `SymbolVisibility.VISIBILITY_EXPORT`)
- `ProtobufDescriptorProto.SymbolVisibility` (type) → `SymbolVisibility` (the enum type) from `@bufbuild/protobuf/wkt`

## Use these instead

- [@bufbuild/protobuf](https://www.npmjs.com/package/@bufbuild/protobuf): the Protobuf runtime for TypeScript (Protobuf-ES): `create`, `toBinary`, `fromBinary`, JSON mapping, descriptors, registries, extensions, a wire-format reader and writer. Fits because: plain data messages and plain functions, descriptors as ordinary objects, conformance-tested against all editions; errors are thrown, so one `try`/`catch` turns them into a `NamedError` failure; Apache-2.0 (with BSD-3-Clause parts).
- [@bufbuild/protoc-gen-es](https://www.npmjs.com/package/@bufbuild/protoc-gen-es): the code generator that turns `.proto` files into typed TypeScript schemas (`UserSchema`, `type User`). Fits because: build-time only; the output is plain TypeScript with no runtime other than `@bufbuild/protobuf`; Apache-2.0.
- [@bufbuild/buf](https://www.npmjs.com/package/@bufbuild/buf): the `buf` CLI: compile, lint, detect breaking changes, run generators, build descriptor sets (`buf build -o set.binpb`). Fits because: a dev dependency that replaces a hand-installed `protoc`; Apache-2.0.

## Notes and gaps

- All 113 exports get their own row and ledger line (no rule row). The mapping is mechanical and was checked by script against `@bufbuild/protobuf` 2.17.0: every upstream interface name exists as a type and as `<Name>Schema` in `@bufbuild/protobuf/wkt`, and every upstream enum name exists as an enum there.
- Naming: upstream uses one name for the interface and the descriptor constant (`FileDescriptorProto` is both); Protobuf-ES separates them (`FileDescriptorProto` the type, `FileDescriptorProtoSchema` the descriptor). Upstream enum constants are objects with a companion type; Protobuf-ES uses TypeScript enums. Importing a library enum is compatible with our erasable-syntax rule, which applies to code we write.
- Enum member names: Protobuf-ES strips the shared prefix where the `.proto` values have one (`FieldDescriptorProto_Type.STRING` for `TYPE_STRING`, `FeatureSet_FieldPresence.EXPLICIT`) and keeps it where they do not (`Edition.EDITION_2023`). The sample member shown in each enum row was read from the 2.17.0 type definitions.
- You need these types when you write a `protoc` plugin, inspect options, or build descriptors by hand. For plugins, `@bufbuild/protoplugin` wraps the request/response handling; it is not listed as a pick because this module is only the data types.
- Replacement names were checked against the type definitions of `@bufbuild/protobuf` 2.17.0 (entry points `@bufbuild/protobuf`, `/wkt`, `/wire`, `/reflect`).

---
<!-- file: api/packages/effect/protobuf/ProtobufMessage.md -->

# packages/effect/protobuf/ProtobufMessage → better-effect

Upstream purpose: Descriptor-driven binary serialisation of message values held as plain objects keyed by field name: `decode` and `encode` take a message descriptor and return a function from bytes to value (or back) that reports failure as a result with a message and a path; unknown fields are kept as raw bytes under a symbol key and written back; a depth limit guards recursion; two helpers read and write extension values stored among the unknown fields.

Module disposition: out-of-scope → `fromBinary(schema, bytes)` / `toBinary(schema, message)` and `getExtension` / `setExtension` from `@bufbuild/protobuf`, wrapped in an op that maps thrown errors to a `NamedError` failure

Package fate: see package summary (`protobuf/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `unknownFields` | const | `out-of-scope` | `message.$unknown` (an array of `{ no, wireType, data }`) | A documented property on every Protobuf-ES message, not a symbol |
| `Message` | interface | `out-of-scope` | `type Order = MessageShape<typeof OrderSchema>` (generated: `import type { Order } from './gen/order_pb.ts'`) | Messages are plain objects with `$typeName`. Build one with `create(OrderSchema, { id: 'o1' })` |
| `ProtobufMessageError` | class | `out-of-scope` | `class BadMessage extends NamedError('BadMessage')<{ cause: unknown }> {}` | Declared by you, in the flat failure union of the op that parses (C17 convention). Protobuf-ES error messages name the field; there is no separate `path` |
| `decode` | const | `out-of-scope` | `const parseOrder = (bytes: Uint8Array) => op<{ errors: BadMessage; deps: {} }>('parseOrder')(async ({ fail }) => { try { return fromBinary(OrderSchema, bytes) } catch (cause) { return fail(new BadMessage({ cause })) } })` | Options: `fromBinary(schema, bytes, { readUnknownFields: false })`. Business validation afterwards with `decode(schema)(order)` from `@better-effect/schema`. The name clash is unfortunate: `@better-effect/schema` `decode` validates values, `fromBinary` parses bytes |
| `encode` | const | `out-of-scope` | `const bytes = toBinary(OrderSchema, order)` | Options: `{ writeUnknownFields: false }`. Throws only for values that do not fit the schema (a programming error, DL-27), so no failure type is needed on the encode side |
| `getExtension` | const | `out-of-scope` | `const value = hasExtension(msg, myExt) ? getExtension(msg, myExt) : undefined` | `getExtension` returns the extension's default when it is absent; `hasExtension` tells the two apart |
| `setExtension` | const | `out-of-scope` | `const next = clone(OrderSchema, msg); setExtension(next, myExt, value)` | Protobuf-ES mutates the message; `clone` first to keep upstream's copy semantics |

## You already have this

Encode and decode, returned as a `Result` in a module of a library whose other results are effects. Protobuf-ES just throws, and one `catch` makes it typed.

**Not our product area; write this instead** (`out-of-scope`, 7)

- `ProtobufMessage.unknownFields` → `message.$unknown` (an array of `{ no, wireType, data }`)
- `ProtobufMessage.Message` → `type Order = MessageShape<typeof OrderSchema>` (generated: `import type { Order } from './gen/order_pb.ts'`)
- `ProtobufMessage.ProtobufMessageError` → `class BadMessage extends NamedError('BadMessage')<{ cause: unknown }> {}`
- `ProtobufMessage.decode` → `const parseOrder = (bytes: Uint8Array) => op<{ errors: BadMessage; deps: {} }>('parseOrder')(async ({ fail }) => { try { return fromBinary(OrderSchema, bytes) } catch (cause) { return fail(new BadMessage({ cause })) } })`
- `ProtobufMessage.encode` → `const bytes = toBinary(OrderSchema, order)`
- `ProtobufMessage.getExtension` → `const value = hasExtension(msg, myExt) ? getExtension(msg, myExt) : undefined`
- `ProtobufMessage.setExtension` → `const next = clone(OrderSchema, msg); setExtension(next, myExt, value)`

## Use these instead

- [@bufbuild/protobuf](https://www.npmjs.com/package/@bufbuild/protobuf): the Protobuf runtime for TypeScript (Protobuf-ES): `create`, `toBinary`, `fromBinary`, JSON mapping, descriptors, registries, extensions, a wire-format reader and writer. Fits because: plain data messages and plain functions, descriptors as ordinary objects, conformance-tested against all editions; errors are thrown, so one `try`/`catch` turns them into a `NamedError` failure; Apache-2.0 (with BSD-3-Clause parts).
- [@bufbuild/protoc-gen-es](https://www.npmjs.com/package/@bufbuild/protoc-gen-es): the code generator that turns `.proto` files into typed TypeScript schemas (`UserSchema`, `type User`). Fits because: build-time only; the output is plain TypeScript with no runtime other than `@bufbuild/protobuf`; Apache-2.0.
- [@bufbuild/buf](https://www.npmjs.com/package/@bufbuild/buf): the `buf` CLI: compile, lint, detect breaking changes, run generators, build descriptor sets (`buf build -o set.binpb`). Fits because: a dev dependency that replaces a hand-installed `protoc`; Apache-2.0.

## Notes and gaps

- Depth limit: upstream takes `maxDepth`; Protobuf-ES enforces its own recursion limit when reading. For untrusted input also cap the byte length before parsing: `if (bytes.length > 1_000_000) return fail(new BadMessage({ cause: 'too large' }))`.
- Length-prefixed streams of messages: `sizeDelimitedDecodeStream(OrderSchema, asyncIterableOfBytes)` and `sizeDelimitedEncode(OrderSchema, order)` from `@bufbuild/protobuf/wire`; the result is an `AsyncIterable`, which `@better-effect/stream` consumes directly.
- JSON mapping (`toJson` / `fromJson`) exists in Protobuf-ES and has no upstream counterpart in this module.
- Error mapping (C17 convention): bytes from outside are untrusted input, so a decode failure is a typed failure, `try { return fromBinary(OrderSchema, bytes) } catch (cause) { return fail(new BadMessage({ cause })) }`; a descriptor that does not resolve at start-up is a defect (DL-27).
- Replacement names were checked against the type definitions of `@bufbuild/protobuf` 2.17.0 (entry points `@bufbuild/protobuf`, `/wkt`, `/wire`, `/reflect`).

---
<!-- file: api/packages/effect/protobuf/ProtobufReader.md -->

# packages/effect/protobuf/ProtobufReader → better-effect

Upstream purpose: A cursor over a byte array that reads the Protobuf wire format: tags, varints in every signed/unsigned/zig-zag flavour (64-bit as `bigint` or as `number`), fixed 32- and 64-bit values, floats, length-delimited bytes (copied or as a view), strings with optional UTF-8 validation, nested sub-readers, and skipping of unknown fields including groups. Malformed input throws an error that carries the offset. Helpers split a tag into field number and wire type.

Module disposition: out-of-scope → `BinaryReader` from `@bufbuild/protobuf/wire`

Package fate: see package summary (`protobuf/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WireType` | const | `out-of-scope` | `WireType.Varint`, `WireType.Bit64`, `WireType.LengthDelimited`, `WireType.StartGroup`, `WireType.EndGroup`, `WireType.Bit32` from `@bufbuild/protobuf/wire` | Same six numbers (0 to 5); upstream calls 1, 2 and 5 `I64`, `Len` and `I32` |
| `WireType` | type | `out-of-scope` | `WireType` (the enum type) from `@bufbuild/protobuf/wire` | A library enum; our own code stays erasable-syntax-only, importing an enum is fine |
| `ProtobufReaderError` | class | `out-of-scope` | `try { parse(new BinaryReader(bytes)) } catch (cause) { return fail(new BadMessage({ cause })) }` | `BinaryReader` throws plain errors (`RangeError`, `Error`) without an offset property; read `reader.pos` in the `catch` if you need the position |
| `ProtobufReader` | class | `out-of-scope` | `const r = new BinaryReader(bytes); const [fieldNo, wireType] = r.tag(); const id = r.string(); const qty = r.int32()` | Methods: `tag`, `skip`, `uint32`, `int32`, `sint32`, `int64`, `uint64`, `sint64`, `bool`, `fixed32`, `sfixed32`, `fixed64`, `sfixed64`, `float`, `double`, `bytes`, `string`; `pos` and `len`. 64-bit methods return `bigint` (or string where bigint is unavailable); `Number(r.int64())` replaces upstream's `*Number` variants |
| `fieldNumber` | const | `out-of-scope` | `const [fieldNo] = r.tag()`; from a raw tag: `tag >>> 3` | `tag()` already splits the tag |
| `wireType` | const | `out-of-scope` | `const [, wireType] = r.tag()`; from a raw tag: `tag & 7` | See `fieldNumber` |
| `make` | const | `out-of-scope` | `new BinaryReader(bytes)` | The bytes are not copied; a sub-message is `new BinaryReader(r.bytes())` |

## You already have this

A varint reader, the one part of Protobuf everyone has written once. Nobody needs to write it twice.

**Not our product area; write this instead** (`out-of-scope`, 7)

- `ProtobufReader.WireType` (const) → `WireType.Varint`, `WireType.Bit64`, `WireType.LengthDelimited`, `WireType.StartGroup`, `WireType.EndGroup`, `WireType.Bit32` from `@bufbuild/protobuf/wire`
- `ProtobufReader.WireType` (type) → `WireType` (the enum type) from `@bufbuild/protobuf/wire`
- `ProtobufReader.ProtobufReaderError` → `try { parse(new BinaryReader(bytes)) } catch (cause) { return fail(new BadMessage({ cause })) }`
- `ProtobufReader.ProtobufReader` → `const r = new BinaryReader(bytes); const [fieldNo, wireType] = r.tag(); const id = r.string(); const qty = r.int32()`
- `ProtobufReader.fieldNumber` → `const [fieldNo] = r.tag()`; from a raw tag: `tag >>> 3`
- `ProtobufReader.wireType` → `const [, wireType] = r.tag()`; from a raw tag: `tag & 7`
- `ProtobufReader.make` → `new BinaryReader(bytes)`

## Use these instead

- [@bufbuild/protobuf](https://www.npmjs.com/package/@bufbuild/protobuf): the Protobuf runtime for TypeScript (Protobuf-ES): `create`, `toBinary`, `fromBinary`, JSON mapping, descriptors, registries, extensions, a wire-format reader and writer. Fits because: plain data messages and plain functions, descriptors as ordinary objects, conformance-tested against all editions; errors are thrown, so one `try`/`catch` turns them into a `NamedError` failure; Apache-2.0 (with BSD-3-Clause parts).
- [@bufbuild/protoc-gen-es](https://www.npmjs.com/package/@bufbuild/protoc-gen-es): the code generator that turns `.proto` files into typed TypeScript schemas (`UserSchema`, `type User`). Fits because: build-time only; the output is plain TypeScript with no runtime other than `@bufbuild/protobuf`; Apache-2.0.
- [@bufbuild/buf](https://www.npmjs.com/package/@bufbuild/buf): the `buf` CLI: compile, lint, detect breaking changes, run generators, build descriptor sets (`buf build -o set.binpb`). Fits because: a dev dependency that replaces a hand-installed `protoc`; Apache-2.0.

## Notes and gaps

- You need a raw reader only for tooling (inspecting unknown payloads, writing a custom codec). Application code uses `fromBinary`.
- Upstream offers `bytesView()` (no copy) and `delimited()` (sub-reader). With `BinaryReader`, `bytes()` returns the field bytes and a sub-reader is a second `BinaryReader` over them.
- Replacement names were checked against the type definitions of `@bufbuild/protobuf` 2.17.0 (entry points `@bufbuild/protobuf`, `/wkt`, `/wire`, `/reflect`).

---
<!-- file: api/packages/effect/protobuf/ProtobufWriter.md -->

# packages/effect/protobuf/ProtobufWriter → better-effect

Upstream purpose: A chainable builder for Protobuf wire-format bytes: tags, varints (64-bit from `bigint`, `number` or decimal string), fixed-width numbers, floats, booleans, strings, bytes and raw pre-encoded chunks, with `fork` / `join` to write a length-delimited sub-message without knowing its length in advance, and `finish` to obtain the bytes.

Module disposition: out-of-scope → `BinaryWriter` from `@bufbuild/protobuf/wire`

Package fate: see package summary (`protobuf/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WireType` | const | `out-of-scope` | `WireType.Varint`, `WireType.Bit64`, `WireType.LengthDelimited`, `WireType.StartGroup`, `WireType.EndGroup`, `WireType.Bit32` from `@bufbuild/protobuf/wire` | The same constant as in `ProtobufReader`; one export there |
| `WireType` | type | `out-of-scope` | `WireType` from `@bufbuild/protobuf/wire` | See `ProtobufReader.WireType` |
| `ProtobufWriter` | class | `out-of-scope` | `const bytes = new BinaryWriter().tag(1, WireType.LengthDelimited).string('o1').tag(3, WireType.LengthDelimited).fork().tag(1, WireType.Varint).uint32(7).join().finish()` | Methods: `tag`, `raw`, `uint32`, `int32`, `sint32`, `bool`, `bytes`, `string`, `float`, `double`, `fixed32`, `sfixed32`, `fixed64`, `sfixed64`, `int64`, `sint64`, `uint64`, `fork`, `join`, `finish`. Same chaining style as upstream |
| `make` | const | `out-of-scope` | `new BinaryWriter()` | No factory function |

## You already have this

The other half of the varint exercise. Same answer.

**Not our product area; write this instead** (`out-of-scope`, 4)

- `ProtobufWriter.WireType` (const) → `WireType.Varint`, `WireType.Bit64`, `WireType.LengthDelimited`, `WireType.StartGroup`, `WireType.EndGroup`, `WireType.Bit32` from `@bufbuild/protobuf/wire`
- `ProtobufWriter.WireType` (type) → `WireType` from `@bufbuild/protobuf/wire`
- `ProtobufWriter.ProtobufWriter` → `const bytes = new BinaryWriter().tag(1, WireType.LengthDelimited).string('o1').tag(3, WireType.LengthDelimited).fork().tag(1, WireType.Varint).uint32(7).join().finish()`
- `ProtobufWriter.make` → `new BinaryWriter()`

## Use these instead

- [@bufbuild/protobuf](https://www.npmjs.com/package/@bufbuild/protobuf): the Protobuf runtime for TypeScript (Protobuf-ES): `create`, `toBinary`, `fromBinary`, JSON mapping, descriptors, registries, extensions, a wire-format reader and writer. Fits because: plain data messages and plain functions, descriptors as ordinary objects, conformance-tested against all editions; errors are thrown, so one `try`/`catch` turns them into a `NamedError` failure; Apache-2.0 (with BSD-3-Clause parts).
- [@bufbuild/protoc-gen-es](https://www.npmjs.com/package/@bufbuild/protoc-gen-es): the code generator that turns `.proto` files into typed TypeScript schemas (`UserSchema`, `type User`). Fits because: build-time only; the output is plain TypeScript with no runtime other than `@bufbuild/protobuf`; Apache-2.0.
- [@bufbuild/buf](https://www.npmjs.com/package/@bufbuild/buf): the `buf` CLI: compile, lint, detect breaking changes, run generators, build descriptor sets (`buf build -o set.binpb`). Fits because: a dev dependency that replaces a hand-installed `protoc`; Apache-2.0.

## Notes and gaps

- Application code uses `toBinary(schema, message)`; the raw writer is for tooling and custom codecs.
- Replacement names were checked against the type definitions of `@bufbuild/protobuf` 2.17.0 (entry points `@bufbuild/protobuf`, `/wkt`, `/wire`, `/reflect`).

---
<!-- file: api/packages/effect/protobuf/index.md -->

# packages/effect/protobuf/index → better-effect

Upstream purpose: Barrel of upstream's Protocol Buffers package (`effect/unstable/protobuf`): resolved descriptors and a registry built from `FileDescriptorProto`s or a compiled descriptor set (`ProtobufDescriptor`), the types and descriptors of `google/protobuf/descriptor.proto` itself (`ProtobufDescriptorProto`), descriptor-driven binary encode/decode of message values including extensions and unknown fields (`ProtobufMessage`), and a low-level wire-format reader and writer (`ProtobufReader`, `ProtobufWriter`).

Module disposition: out-of-scope → `@bufbuild/protobuf` (Protobuf-ES): `create` / `toBinary` / `fromBinary` on generated schemas, `createFileRegistry` for descriptor sets, `BinaryReader` / `BinaryWriter` from `@bufbuild/protobuf/wire`

Package fate: out of scope: there is no `@better-effect/protobuf`. Protocol Buffers are a data format, and data formats are libraries (C18, page "Data formats: bring a parser"). Use `@bufbuild/protobuf` with generated schemas (`@bufbuild/protoc-gen-es`, `buf`); its functions throw on malformed input, so one `try`/`catch` in the op maps them to a `NamedError` failure (C17 error-mapping convention)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ProtobufDescriptor` | namespace-re-export | `out-of-scope` | `const registry = createFileRegistry(fromBinary(FileDescriptorSetSchema, bytes)); const Order = registry.getMessage('shop.v1.Order')` | See `protobuf/ProtobufDescriptor`. `createFileRegistry`, `fromBinary` from `@bufbuild/protobuf`; `FileDescriptorSetSchema` from `@bufbuild/protobuf/wkt` |
| `ProtobufDescriptorProto` | namespace-re-export | `out-of-scope` | `import { FileDescriptorProtoSchema, type FileDescriptorProto } from '@bufbuild/protobuf/wkt'` | See `protobuf/ProtobufDescriptorProto`: every message, enum and descriptor of `descriptor.proto` has a same-named export there |
| `ProtobufMessage` | namespace-re-export | `out-of-scope` | `const bytes = toBinary(OrderSchema, create(OrderSchema, { id: 'o1', qty: 2 })); const order = fromBinary(OrderSchema, bytes)` | See `protobuf/ProtobufMessage` |
| `ProtobufReader` | namespace-re-export | `out-of-scope` | `const r = new BinaryReader(bytes); while (r.pos < r.len) { const [fieldNo, wireType] = r.tag(); r.skip(wireType, fieldNo); }` | See `protobuf/ProtobufReader`. `BinaryReader` from `@bufbuild/protobuf/wire` |
| `ProtobufWriter` | namespace-re-export | `out-of-scope` | `const bytes = new BinaryWriter().tag(1, WireType.LengthDelimited).string('o1').tag(2, WireType.Varint).int32(2).finish()` | See `protobuf/ProtobufWriter`. `BinaryWriter`, `WireType` from `@bufbuild/protobuf/wire` |

## You already have this

A second Protobuf runtime, including a hand-kept copy of `descriptor.proto`. The first one is maintained by people who do nothing else.

**Not our product area; write this instead** (`out-of-scope`, 5)

- `protobuf.ProtobufDescriptor` → `const registry = createFileRegistry(fromBinary(FileDescriptorSetSchema, bytes)); const Order = registry.getMessage('shop.v1.Order')`
- `protobuf.ProtobufDescriptorProto` → `import { FileDescriptorProtoSchema, type FileDescriptorProto } from '@bufbuild/protobuf/wkt'`
- `protobuf.ProtobufMessage` → `const bytes = toBinary(OrderSchema, create(OrderSchema, { id: 'o1', qty: 2 })); const order = fromBinary(OrderSchema, bytes)`
- `protobuf.ProtobufReader` → `const r = new BinaryReader(bytes); while (r.pos < r.len) { const [fieldNo, wireType] = r.tag(); r.skip(wireType, fieldNo); }`
- `protobuf.ProtobufWriter` → `const bytes = new BinaryWriter().tag(1, WireType.LengthDelimited).string('o1').tag(2, WireType.Varint).int32(2).finish()`

## Use these instead

- [@bufbuild/protobuf](https://www.npmjs.com/package/@bufbuild/protobuf): the Protobuf runtime for TypeScript (Protobuf-ES): `create`, `toBinary`, `fromBinary`, JSON mapping, descriptors, registries, extensions, a wire-format reader and writer. Fits because: plain data messages and plain functions, descriptors as ordinary objects, conformance-tested against all editions; errors are thrown, so one `try`/`catch` turns them into a `NamedError` failure; Apache-2.0 (with BSD-3-Clause parts).
- [@bufbuild/protoc-gen-es](https://www.npmjs.com/package/@bufbuild/protoc-gen-es): the code generator that turns `.proto` files into typed TypeScript schemas (`UserSchema`, `type User`). Fits because: build-time only; the output is plain TypeScript with no runtime other than `@bufbuild/protobuf`; Apache-2.0.
- [@bufbuild/buf](https://www.npmjs.com/package/@bufbuild/buf): the `buf` CLI: compile, lint, detect breaking changes, run generators, build descriptor sets (`buf build -o set.binpb`). Fits because: a dev dependency that replaces a hand-installed `protoc`; Apache-2.0.
- [protobufjs](https://www.npmjs.com/package/protobufjs): an alternative Protobuf runtime that can load `.proto` files at run time without a build step. Fits because: useful when schemas arrive at run time as text and you have no descriptor set; callback-free API, throws on malformed input; BSD-3-Clause.
- [@connectrpc/connect](https://www.npmjs.com/package/@connectrpc/connect): RPC over Protobuf service definitions (Connect, gRPC and gRPC-Web protocols) with promise and async-iterable clients. Fits because: calls take `{ signal }` and return promises, so each call lifts with `airlock`; uses the same `@bufbuild/protobuf` descriptors; Apache-2.0.

## Notes and gaps

- Package fate: out of scope: there is no `@better-effect/protobuf`. Protocol Buffers are a data format, and data formats are libraries (C18, page "Data formats: bring a parser"). Use `@bufbuild/protobuf` with generated schemas (`@bufbuild/protoc-gen-es`, `buf`); its functions throw on malformed input, so one `try`/`catch` in the op maps them to a `NamedError` failure (C17 error-mapping convention).
- Coherence: C18 `encoding/SchemaBinary` already points schema-first binary formats at `@bufbuild/protobuf`; C08 `Codegen` leaves protobuf client generation to ecosystem tools. Standard Schema has no structural introspection, so a validator cannot be turned into a `.proto` (C18 convention): the `.proto` file is the source of truth and `decode(schema)` validates business rules after `fromBinary`.
- RPC on top of Protobuf services is also a library: `@connectrpc/connect` (Connect, gRPC, gRPC-Web). better-effect's own RPC story is the oRPC recipe (C27), which is JSON-based; a Protobuf-service recipe is not planned and not asked for here.
- Typical op: `const order = await use(parseOrder(bytes))` where `parseOrder` wraps `fromBinary` as above; sending is `fetch(url, { method: 'POST', body: toBinary(OrderSchema, order), signal })`.
- Error mapping (C17 convention): bytes from outside are untrusted input, so a decode failure is a typed failure, `try { return fromBinary(OrderSchema, bytes) } catch (cause) { return fail(new BadMessage({ cause })) }`; a descriptor that does not resolve at start-up is a defect (DL-27).
- Replacement names were checked against the type definitions of `@bufbuild/protobuf` 2.17.0 (entry points `@bufbuild/protobuf`, `/wkt`, `/wire`, `/reflect`).
- Docs: section "Protocol Buffers (upstream `effect/unstable/protobuf`)" in the page "Data formats: bring a parser".

---
<!-- file: api/packages/effect/socket/DatagramSocket.md -->

# packages/effect/socket/DatagramSocket → better-effect

Upstream purpose: A UDP socket as a service: acquiring the reader binds a native socket and yields received packets (payload plus sender address) from a bounded queue with a drop counter, the local address, and multicast group membership (including source-specific); the writer sends one or many packets, waiting until a reader is open, to an explicit address, to the sender of a received packet, or to the connected peer. A second layer defines the contract platform integrations implement (a callback-style backing socket and its events) and builds the service from it. Errors are one wrapper with five reasons: open (address in use, not available, permission), read and write (message too large, unreachable, refused, permission), closed, and unsupported capability on this runtime.

Module disposition: platform → `node:dgram`: `createSocket`, `bind`, the `message` event, `send`, `addMembership`; received packets as an async iterable with `on(sock, 'message', { signal })`, bounded with a `channel` from `@better-effect/sync` when the consumer can fall behind

Package fate: see package summary (`socket/index`)

## Exports (24)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write | No runtime type-id brands (CC-08) |
| `DatagramSocket` | const | `not-needed` | A field in the op's declared deps: `deps: { udp: Socket }` (`Socket` from `node:dgram`) | No service tags (CC-03, CC-08) |
| `DatagramSocket` | interface | `platform` | `const sock = createSocket({ type: 'udp4', reuseAddr: true, signal }); sock.bind(41234); await once(sock, 'listening')` | One object for both directions. The `signal` option closes the socket on abort |
| `Datagram` | interface | `platform` | `sock.on('message', (msg: Buffer, rinfo: RemoteInfo) => …)`: `msg` is the payload, `rinfo.address` / `rinfo.port` / `rinfo.family` the sender | `Buffer` is a `Uint8Array`. `RemoteInfo` from `node:dgram` |
| `OutgoingDatagram` | interface | `platform` | `sock.send(payload, port, host)`; reply to a sender: `sock.send(reply, rinfo.port, rinfo.address)`; connected socket: `sock.send(payload)` | Strings are accepted and sent as UTF-8 |
| `Reader` | interface | `platform` | `for await (const [msg, rinfo] of on(sock, 'message', { signal })) handle(msg, rinfo)`; local address: `sock.address()`; multicast: `sock.addMembership(group, iface)` or `sock.addSourceSpecificMembership(source, group, iface)` | `on` from `node:events` buffers without a bound. For upstream's bounded queue and drop counter see `ReceiveBufferOptions`. Leave a group with `sock.dropMembership(group, iface)` in a `finally` |
| `Writer` | interface | `platform` | `const send = promisify(sock.send.bind(sock)) as (msg: Uint8Array, port: number, host: string) => Promise<number>; await send(payload, 41234, '10.0.0.7')` | Many packets: `await Promise.all(batch.map((d) => send(d.payload, d.port, d.host)))`. Upstream makes writes wait for an open reader; here the socket is bound before anyone gets it (`once(sock, 'listening')`) |
| `ReceiveBufferOptions` | interface | `package` | `const inbox = channel<Packet>({ capacity: 1024 }); let dropped = 0; sock.on('message', (msg, rinfo) => { if (!inbox.trySend({ msg, rinfo })) dropped++ })`, then `for await (const p of inbox) …` | `channel` from `@better-effect/sync` (assumed shape, CONVENTIONS). This is upstream's `dropping` strategy; `sliding` (drop the oldest) is `if (!inbox.trySend(p)) { inbox.tryReceive(); inbox.trySend(p); dropped++ }` |
| `make` | const | `not-needed` | Nothing to construct in production; in tests fake a port: `type Udp = { send(payload: Uint8Array, port: number, host: string): Promise<void>; packets: AsyncIterable<Packet> }` | See `Socket.make` |
| `BackingAddress` | interface | `platform` | `{ address: string; port: number }` as returned by `sock.address()` | Recipe plumbing upstream; a platform type here |
| `BackingSocket` | interface | `not-needed` | Nothing to implement: `dgram.Socket` is the native socket (`Bun.udpSocket`, `Deno.listenDatagram` on the other runtimes) | The contract upstream's per-runtime integrations fulfil; without the neutral service there is nothing to adapt to |
| `BackingEvents` | interface | `platform` | `sock.on('message', onPacket); sock.on('error', onError); sock.on('close', onClose)` | The same four callbacks as events (ICMP-reported errors arrive on `error`) |
| `IoErrorKind` | type | `core` | `type IoErrorKind = 'MessageTooLarge' \| 'Unreachable' \| 'ConnectionRefused' \| 'PermissionDenied' \| 'Unknown'`, derived from the errno by the classifier in the example under "Error classification" | A field on your `NamedError` failure, not a class per kind. An errno outside the table, or no errno, gives `Unknown` |
| `DatagramSocketOpenError` | class | `core` | `class DatagramSocketOpenError extends NamedError('DatagramSocketOpenError')<{ code?: string; cause: unknown }> {}`; `airlock({ classify: (cause) => toDatagramSocketOpenError(cause) })(() => once(sock, 'listening'))` | `code` is the raw errno (`EADDRINUSE`, `EADDRNOTAVAIL`, `EACCES`, …) and is left out when the cause has none (Q79); upstream's four kinds are these codes renamed |
| `DatagramSocketReadError` | class | `core` | `class DatagramSocketReadError extends NamedError('DatagramSocketReadError')<{ kind: IoErrorKind; code?: string; cause: unknown }> {}`; `toDatagramSocketReadError(cause)` builds it | From the socket's `error` event while receiving; `on(sock, 'message')` rejects with it. `code` keeps the raw errno and is left out when there is none |
| `DatagramSocketWriteError` | class | `core` | `class DatagramSocketWriteError extends NamedError('DatagramSocketWriteError')<{ kind: IoErrorKind; code?: string; host: string; port: number; cause: unknown }> {}`; `airlock({ classify: (cause) => toDatagramSocketWriteError(cause, { host, port }) })(() => send(payload, port, host))` | Carries the destination, as upstream. `code` keeps the raw errno and is left out when there is none |
| `DatagramSocketClosedError` | class | `core` | `class DatagramSocketClosedError extends NamedError('DatagramSocketClosedError')<{}> {}` if a caller must react; otherwise the receive loop simply ends when the socket closes | When the close comes from your own abort, the op is `aborted`, not failed |
| `DatagramSocketUnsupportedError` | class | `not-needed` | Nothing to declare: a missing capability is a missing method, which TypeScript reports when you compile against that runtime's types | Browsers and Cloudflare Workers have no UDP at all; that is a deployment fact, not a run-time failure to model |
| `DatagramSocketErrorReason` | const | `open` | Q-C11-09. Today: UDP failures stay in the process that owns the socket; if one must be reported elsewhere, send plain data: `{ name: e.name, kind: e.kind }` | Q-C11-09 (open since C11): does `NamedError` get a schema-backed variant for failures that cross a process boundary? Same dependency as `Socket.SocketErrorReason` |
| `DatagramSocketErrorReason` | type | `core` | `type DatagramSocketFailure = DatagramSocketReadError \| DatagramSocketWriteError` | Flat union of the read and write errors (Q73c, C20 convention). The open and closed errors stay separate classes: an op lists them next to it in its `errors` when it can raise them |
| `DatagramSocketErrorTypeId` | const | `not-needed` | Nothing to write | No runtime type-id brands (CC-08) |
| `isDatagramSocketError` | const | `core` | `if (r.kind === 'failure' && r.error.name === 'DatagramSocketWriteError') …` | Narrow by `name` (CC-01) |
| `DatagramSocketError` | class | `not-needed` | Nothing to write: no wrapper around the union | Flat `NamedError` failures (CC-01) |
| `makeFromBackingSocket` | const | `not-needed` | Nothing to build: bind a `dgram` socket and, if you want the bounded inbox, add the three lines from `ReceiveBufferOptions` | The constructor that turns a recipe's backing socket into the service |

## You already have this

UDP, the protocol with no connections and no guarantees, given a scoped exclusive reader, a writer that waits for it, and a five-reason error hierarchy.

**In `@better-effect/core`** (`core`, 7)

- `DatagramSocket.IoErrorKind` → `type IoErrorKind = 'MessageTooLarge' | 'Unreachable' | 'ConnectionRefused' | 'PermissionDenied' | 'Unknown'`, derived from the errno by the classifier in the example under "Error classification"
- `DatagramSocket.DatagramSocketOpenError` → `class DatagramSocketOpenError extends NamedError('DatagramSocketOpenError')<{ code?: string; cause: unknown }> {}`; `airlock({ classify: (cause) => toDatagramSocketOpenError(cause) })(() => once(sock, 'listening'))`
- `DatagramSocket.DatagramSocketReadError` → `class DatagramSocketReadError extends NamedError('DatagramSocketReadError')<{ kind: IoErrorKind; code?: string; cause: unknown }> {}`; `toDatagramSocketReadError(cause)` builds it
- `DatagramSocket.DatagramSocketWriteError` → `class DatagramSocketWriteError extends NamedError('DatagramSocketWriteError')<{ kind: IoErrorKind; code?: string; host: string; port: number; cause: unknown }> {}`; `airlock({ classify: (cause) => toDatagramSocketWriteError(cause, { host, port }) })(() => send(payload, port, host))`
- `DatagramSocket.DatagramSocketClosedError` → `class DatagramSocketClosedError extends NamedError('DatagramSocketClosedError')<{}> {}` if a caller must react; otherwise the receive loop simply ends when the socket closes
- `DatagramSocket.DatagramSocketErrorReason` (type) → `type DatagramSocketFailure = DatagramSocketReadError | DatagramSocketWriteError`
- `DatagramSocket.isDatagramSocketError` → `if (r.kind === 'failure' && r.error.name === 'DatagramSocketWriteError') …`

**In another `@better-effect/*` package** (`package`, 1)

- `DatagramSocket.ReceiveBufferOptions` → `const inbox = channel<Packet>({ capacity: 1024 }); let dropped = 0; sock.on('message', (msg, rinfo) => { if (!inbox.trySend({ msg, rinfo })) dropped++ })`, then `for await (const p of inbox) …`

**The platform already does it** (`platform`, 7)

- `DatagramSocket.DatagramSocket` (interface) → `const sock = createSocket({ type: 'udp4', reuseAddr: true, signal }); sock.bind(41234); await once(sock, 'listening')`
- `DatagramSocket.Datagram` → `sock.on('message', (msg: Buffer, rinfo: RemoteInfo) => …)`: `msg` is the payload, `rinfo.address` / `rinfo.port` / `rinfo.family` the sender
- `DatagramSocket.OutgoingDatagram` → `sock.send(payload, port, host)`; reply to a sender: `sock.send(reply, rinfo.port, rinfo.address)`; connected socket: `sock.send(payload)`
- `DatagramSocket.Reader` → `for await (const [msg, rinfo] of on(sock, 'message', { signal })) handle(msg, rinfo)`; local address: `sock.address()`; multicast: `sock.addMembership(group, iface)` or `sock.addSourceSpecificMembership(source, group, iface)`
- `DatagramSocket.Writer` → `const send = promisify(sock.send.bind(sock)) as (msg: Uint8Array, port: number, host: string) => Promise<number>; await send(payload, 41234, '10.0.0.7')`
- `DatagramSocket.BackingAddress` → `{ address: string; port: number }` as returned by `sock.address()`
- `DatagramSocket.BackingEvents` → `sock.on('message', onPacket); sock.on('error', onError); sock.on('close', onClose)`

**The concept is gone; write this instead** (`not-needed`, 8)

- `DatagramSocket.TypeId` → Nothing to write
- `DatagramSocket.DatagramSocket` (const) → A field in the op's declared deps: `deps: { udp: Socket }` (`Socket` from `node:dgram`)
- `DatagramSocket.make` → Nothing to construct in production; in tests fake a port: `type Udp = { send(payload: Uint8Array, port: number, host: string): Promise<void>; packets: AsyncIterable<Packet> }`
- `DatagramSocket.BackingSocket` → Nothing to implement: `dgram.Socket` is the native socket (`Bun.udpSocket`, `Deno.listenDatagram` on the other runtimes)
- `DatagramSocket.DatagramSocketUnsupportedError` → Nothing to declare: a missing capability is a missing method, which TypeScript reports when you compile against that runtime's types
- `DatagramSocket.DatagramSocketErrorTypeId` → Nothing to write
- `DatagramSocket.DatagramSocketError` → Nothing to write: no wrapper around the union
- `DatagramSocket.makeFromBackingSocket` → Nothing to build: bind a `dgram` socket and, if you want the bounded inbox, add the three lines from `ReceiveBufferOptions`

**Still open; what you write today** (`open`, 1)

- `DatagramSocket.DatagramSocketErrorReason` (const) → Q-C11-09. Today: UDP failures stay in the process that owns the socket; if one must be reported elsewhere, send plain data: `{ name: e.name, kind: e.kind }`

## Use these instead

Nothing to install: `node:dgram` (Node, and Bun and Deno through their Node compatibility), plus `node:events` for `once` / `on`. We list no package: the UDP libraries on npm are either protocol-specific (DNS, mDNS, QUIC, StatsD) or unmaintained, and the built-in covers everything this module does, including source-specific multicast.

### Error classification

One errno table and one classifier build the open, read and write errors. `code` is the raw errno string and is left out when the cause has none; `kind` is then `Unknown`, as it is for an errno outside the table.

```ts reference
import { NamedError } from '@better-effect/core';

type IoErrorKind = 'MessageTooLarge' | 'Unreachable' | 'ConnectionRefused' | 'PermissionDenied' | 'Unknown';

class DatagramSocketOpenError extends NamedError('DatagramSocketOpenError')<{ code?: string; cause: unknown }> {}
class DatagramSocketReadError extends NamedError('DatagramSocketReadError')<{ kind: IoErrorKind; code?: string; cause: unknown }> {}
class DatagramSocketWriteError extends NamedError('DatagramSocketWriteError')<{ kind: IoErrorKind; code?: string; host: string; port: number; cause: unknown }> {}
class DatagramSocketClosedError extends NamedError('DatagramSocketClosedError')<{}> {}

type DatagramSocketFailure = DatagramSocketReadError | DatagramSocketWriteError;

const IO_ERROR_KINDS: ReadonlyMap<string, IoErrorKind> = new Map<string, IoErrorKind>([
  ['EMSGSIZE', 'MessageTooLarge'],
  ['ENETUNREACH', 'Unreachable'],
  ['EHOSTUNREACH', 'Unreachable'],
  ['ECONNREFUSED', 'ConnectionRefused'],
  ['EACCES', 'PermissionDenied'],
]);

const errnoOf = (cause: unknown): string | undefined => {
  if (typeof cause !== 'object' || cause === null) return undefined;
  const code: unknown = Reflect.get(cause, 'code');
  return typeof code === 'string' && code !== '' ? code : undefined;
};

const codeField = (code: string | undefined): { code?: string } => (code === undefined ? {} : { code });

const kindOf = (code: string | undefined): IoErrorKind =>
  code === undefined ? 'Unknown' : (IO_ERROR_KINDS.get(code) ?? 'Unknown');

const toDatagramSocketOpenError = (cause: unknown): DatagramSocketOpenError =>
  new DatagramSocketOpenError({ cause, ...codeField(errnoOf(cause)) });

const toDatagramSocketReadError = (cause: unknown): DatagramSocketReadError => {
  const code = errnoOf(cause);
  return new DatagramSocketReadError({ kind: kindOf(code), cause, ...codeField(code) });
};

const toDatagramSocketWriteError = (
  cause: unknown,
  to: { host: string; port: number },
): DatagramSocketWriteError => {
  const code = errnoOf(cause);
  return new DatagramSocketWriteError({ kind: kindOf(code), host: to.host, port: to.port, cause, ...codeField(code) });
};
```

## Notes and gaps

- Error lists: `DatagramSocketFailure` holds the read and write errors only. An op lists `DatagramSocketOpenError` in its `errors` when it can raise it. An op lists `DatagramSocketClosedError` in its `errors` when it can raise it. A close caused by the op's own abort ends it as `aborted`.
- Exclusive reader: upstream allows one reader at a time and re-opens the native socket per reader. With a platform socket there is one object; give it to one consumer (a single `for await` loop) and fan out with a `topic` (`@better-effect/sync`, N-C10-02) if several parts of the app listen.
- Lifetime: `wire({ udp: () => resource(async () => { const s = createSocket('udp4'); s.bind(41234); await once(s, 'listening'); return s }, (s) => new Promise<void>((done) => s.close(() => done()))) })`.
- IPv6 zones and address parsing are covered by C23 `net` (platform recipes).
- Q-C11-09 (open since C11): does `NamedError` get a schema-backed variant for failures that cross a process boundary? One row here (`DatagramSocketErrorReason` const) depends on it.

---
<!-- file: api/packages/effect/socket/Socket.md -->

# packages/effect/socket/Socket → better-effect

Upstream purpose: A transport-neutral bidirectional socket: acquiring the reader opens the connection and gives a pull function for incoming frames (bytes or text), acquiring the writer gives functions to send frames or a close event, and readers can upgrade a plain connection to TLS in place. Constructors build a socket from a WebSocket (dialled through a replaceable constructor service, with open timeout, subprotocols and headers) or from a readable/writable stream pair; recipes expose a socket as a duplex channel or a byte stream. Errors are one wrapper class with five reasons: read, write, open (with a timeout variant), upgrade and close (code and reason).

Module disposition: platform → `WebSocket` for messages; `node:net` / `node:tls` sockets as `{ readable, writable }` via `Duplex.toWeb` for bytes; opened inside an op, held with `resource`, failures as a flat `NamedError` union

Package fate: see package summary (`socket/index`)

## Exports (41)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write | No runtime type-id brands (CC-08) |
| `isSocket` | const | `platform` | `x instanceof WebSocket` (or `x instanceof Socket` from `node:net`) | Platform classes have real constructors |
| `Socket` | const | `not-needed` | A field in the op's declared deps: `deps: { ws: WebSocket }` | No service tags (CC-03, CC-08) |
| `Socket` | interface | `platform` | `WebSocket` (messages) or `{ readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }` (bytes) | Two platform shapes for two different things. Upstream opens the connection when the reader is acquired; here it is open when `openWebSocket` returns |
| `Reader` | interface | `platform` | `for await (const chunk of messages(ws)) handle(chunk)`; TCP: `for await (const chunk of readable) handle(chunk)` | `messages` is the recipe below. Event style also works: `ws.addEventListener('message', (ev) => handle(ev.data), { signal })`. TLS upgrade (STARTTLS): `const secure = tlsConnect({ socket, servername })` from `node:tls` |
| `Writer` | interface | `platform` | `ws.send(data)`; close: `ws.close(1000, 'done')`; TCP: `const w = writable.getWriter(); await w.write(bytes)` | `ws.send` never waits; watch `ws.bufferedAmount` if you send faster than the network. The Web Stream writer awaits, which is the backpressure upstream's writer provides |
| `TlsUpgradeOptions` | interface | `platform` | `tlsConnect({ socket, servername, key: reveal(deps.tlsKey), cert, ca, passphrase: reveal(deps.tlsPass), ALPNProtocols: ['h2'], rejectUnauthorized: true })` | `ConnectionOptions` from `node:tls`. Secrets stay `Redacted` (`@better-effect/config`) until this call |
| `make` | const | `not-needed` | Nothing to construct in production. For a test, depend on a narrow port instead of the socket: `type Conn = { send(data: Uint8Array): void; incoming: AsyncIterable<Uint8Array>; close(): void }` and hand in a fake with `fakeDeps` | Building a custom socket from reader and writer effects is how upstream writes transports and fakes; a port type covers the second, platform objects the first |
| `readerBytes` | const | `platform` | `ws.binaryType = 'arraybuffer'`, then `typeof ev.data === 'string' ? new TextEncoder().encode(ev.data) : new Uint8Array(ev.data)` | What `messages(ws)` in the recipe does |
| `readerString` | const | `platform` | `messages(ws).pipeThrough(new TextDecoderStream('utf-8'))` | `TextDecoderStream` handles code points split across chunks and flushes at the end, the two things upstream implements by hand |
| `CloseEvent` | class | `platform` | Sending: `ws.close(1000, 'bye')`. Receiving: `ws.addEventListener('close', (ev) => log(ev.code, ev.reason))` | The DOM `CloseEvent`. Upstream writes a close event into the writer; the platform has a method |
| `isCloseEvent` | const | `platform` | `ev.type === 'close'` | Events arrive on separate listeners, so there is rarely a union to narrow |
| `SocketErrorTypeId` | type | `not-needed` | Nothing to write | No runtime type-id brands (CC-08) |
| `SocketErrorTypeId` | const | `not-needed` | Nothing to write | No runtime type-id brands (CC-08) |
| `isSocketError` | const | `core` | `if (r.kind === 'failure' && r.error.name === 'SocketCloseError') …` on the op's `Result` | Failures are narrowed by `name` (CC-01); no guard function |
| `SocketReadError` | class | `core` | `class SocketReadFailed extends NamedError('SocketReadFailed')<{ cause: unknown }> {}` | Declared by the app; produced where the stream is consumed. Stream error typing is Q-C08-10 |
| `SocketWriteError` | class | `core` | `class SocketWriteFailed extends NamedError('SocketWriteFailed')<{ cause: unknown }> {}`; `airlock({ classify: (cause) => new SocketWriteFailed({ cause }) })(() => writer.write(bytes))` | `ws.send` throws only when the socket is not open (`InvalidStateError`) |
| `SocketOpenError` | class | `core` | `class SocketOpenFailed extends NamedError('SocketOpenFailed')<{ kind: 'timeout' \| 'unknown'; cause: unknown }> {}` | Returned by the `openWebSocket` recipe. Same two kinds as upstream |
| `SocketUpgradeError` | class | `core` | `class TlsUpgradeFailed extends NamedError('TlsUpgradeFailed')<{ cause: unknown }> {}` | From the `error` event of the socket `tlsConnect` returns. A `WebSocket` cannot be upgraded; that case is a type error here, not a run-time failure |
| `SocketCloseError` | class | `core` | `class SocketCloseError extends NamedError('SocketCloseError')<{ code: number; reason: string }> {}` | Built from the `close` event. Upstream treats every close as an error and lets callers ignore code 1000; the recipe ends the stream on 1000 and errors otherwise |
| `SocketErrorReason` | const | `open` | Q-C11-09. Today, if a socket failure must be sent to another process, a wire schema next to the classes: `const SocketFailureWire = z.discriminatedUnion('name', [z.object({ name: z.literal('SocketCloseError'), code: z.number(), reason: z.string() }), z.object({ name: z.literal('SocketOpenFailed'), kind: z.enum(['timeout', 'unknown']) })])` | Q-C11-09 (open since C11): does `NamedError` get a schema-backed variant for failures that cross a process boundary? Upstream's socket errors are schemas so that its RPC layer can serialise them; here that need only arises if you forward them yourself |
| `SocketErrorReason` | type | `core` | `type SocketFailure = SocketOpenFailed \| SocketReadFailed \| SocketWriteFailed \| SocketCloseError \| TlsUpgradeFailed` | A flat union (C20 convention), listed in `errors` of the ops that can produce them |
| `SocketError` | class | `not-needed` | Nothing to write: there is no wrapper around the union; `errors: SocketOpenFailed \| SocketCloseError` names the cases directly | Failures are flat `NamedError` unions; a `reason` field one level down is the nesting we avoid (CC-01) |
| `toChannel` | const | `open` | Q-C30-02. Today: `const pair = { readable: messages(ws), writable: new WritableStream<Uint8Array \| string>({ write: (chunk) => ws.send(chunk), close: () => ws.close(1000) }) }`; TCP needs nothing: `Duplex.toWeb(socket)` Recommended (⚑ D-45 / Q-C30-02, not decided): a recipe on "Sockets: use the runtime". | Q-C30-02 (open): a `WebSocket` is event-based and has no receive backpressure, while everything else in better-effect that moves bytes is a Web Stream (C12). Should `@better-effect/stream` ship a small bridge, say `fromWebSocket(ws, { capacity, overflow })` returning `{ readable, writable }` with a bounded receive buffer and close codes mapped to stream end or error; or is the twenty-line `ReadableStream` wrapper in the docs enough? Working assumption: recipe (shown in `socket/Socket`), no operator. Related: Q-P03-01 (stream operator scope), Q-C08-10 (stream error typing). |
| `toChannelString` | const | `platform` | `pair.readable.pipeThrough(new TextDecoderStream())` | The text variant is one `pipeThrough` on the byte variant. No Channel type under streams (C12) |
| `toChannelWith` | const | `not-needed` | Nothing to write: a type-parameter helper for the channel's input error | No Channel type (C12) |
| `toStream` | const | `platform` | `messages(ws)` (recipe); TCP: `Readable.toWeb(socket)` | A `ReadableStream<Uint8Array>`, which every `@better-effect/stream` operator accepts. Whether the recipe becomes an operator is Q-C30-02 |
| `makeChannel` | const | `not-needed` | `const { ws } = deps`, then as `toChannel` | Reads the socket from the context; here it is a declared dep |
| `WebSocketEvent` | interface | `platform` | `MessageEvent`, `CloseEvent`, `Event` | DOM types; in Node they come with `@types/node` |
| `WebSocketLike` | interface | `platform` | `WebSocket` (the type) | The `ws` package's client and `partysocket` implement the same interface, so code typed against `WebSocket` accepts all three |
| `WebSocketClientOptions` | interface | `platform` | `new WebSocket(url, { protocols: ['chat.v1'], headers: { authorization: 'Bearer ' + reveal(deps.token) } })` on Node 24+ | The options-object form with `headers` is a Node (undici) extension; Bun accepts `headers` too. Browsers accept only protocols: put credentials in a subprotocol, a cookie or the first message |
| `WebSocketConstructorOptions` | type | `platform` | `string \| string[] \| { protocols?: string \| string[]; headers?: Record<string, string> }` | Second argument of `new WebSocket` |
| `WebSocket` | class | `not-needed` | `const ws = await use(openWebSocket(url))`: the socket is a local variable | Upstream exposes the live WebSocket as a context service to the code that uses the socket |
| `WebSocketConstructor` | class | `not-needed` | `globalThis.WebSocket`; where a test must not dial, a factory in deps: `deps: { dial: (url: string) => WebSocket }` | No service tags (CC-03, CC-08). On Node below 22, `import WebSocket from 'ws'` |
| `layerWebSocketConstructorGlobal` | const | `not-needed` | Nothing to provide: `new WebSocket(url)` | No layers (CC-08); the composition root is `wire({ … })` |
| `makeWebSocket` | const | `platform` | `const ws = await use(openWebSocket('wss://example.com/feed'))` | The recipe below: open timeout, typed failure, cancellation through the op's `signal`. Subprotocols and headers go to the constructor |
| `fromWebSocket` | const | `platform` | `openWebSocket` with the constructor call swapped: `const ws = deps.dial(url)` | Upstream re-runs the acquisition for every reader, which is how it reconnects; here reconnection is `new ReconnectingWebSocket(url)` from `partysocket`, or `retry(openWebSocket(url), { times: 5, delay })` for the open step |
| `makeWebSocketChannel` | const | `platform` | `const ws = await use(openWebSocket(url))`, then the pair from `toChannel` | No Channel type (C12) |
| `layerWebSocket` | const | `package` | `wire({ ws: ({ config }: { config: Config }) => resource(async () => unwrap(await run(openWebSocket(config.feedUrl), {})), (ws) => ws.close(1000)) })` | `@better-effect/wire` builds it once; `resource` (`@better-effect/core`, CC-05) closes it with the deps. No layers (CC-08); the composition root is `wire({ … })` |
| `InputTransformStream` | interface | `platform` | `{ readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }` | The shape of `Duplex.toWeb(socket)`, a `TransformStream`, a WebTransport bidirectional stream, `Deno.connect()` results |
| `fromTransformStream` | const | `platform` | Use the pair as it is: `const w = pair.writable.getWriter(); await w.write(bytes); for await (const chunk of pair.readable) handle(chunk)` | The pair already is the neutral byte-socket shape; wrapping it in another one adds nothing |

## You already have this

Forty-one exports to make a WebSocket look like a TCP socket and a TCP socket look like a channel. The reader is acquired, the writer is scoped, and `ws.send(data)` is still there underneath.

**In `@better-effect/core`** (`core`, 7)

- `Socket.isSocketError` → `if (r.kind === 'failure' && r.error.name === 'SocketCloseError') …` on the op's `Result`
- `Socket.SocketReadError` → `class SocketReadFailed extends NamedError('SocketReadFailed')<{ cause: unknown }> {}`
- `Socket.SocketWriteError` → `class SocketWriteFailed extends NamedError('SocketWriteFailed')<{ cause: unknown }> {}`; `airlock({ classify: (cause) => new SocketWriteFailed({ cause }) })(() => writer.write(bytes))`
- `Socket.SocketOpenError` → `class SocketOpenFailed extends NamedError('SocketOpenFailed')<{ kind: 'timeout' | 'unknown'; cause: unknown }> {}`
- `Socket.SocketUpgradeError` → `class TlsUpgradeFailed extends NamedError('TlsUpgradeFailed')<{ cause: unknown }> {}`
- `Socket.SocketCloseError` → `class SocketCloseError extends NamedError('SocketCloseError')<{ code: number; reason: string }> {}`
- `Socket.SocketErrorReason` (type) → `type SocketFailure = SocketOpenFailed | SocketReadFailed | SocketWriteFailed | SocketCloseError | TlsUpgradeFailed`

**In another `@better-effect/*` package** (`package`, 1)

- `Socket.layerWebSocket` → `wire({ ws: ({ config }: { config: Config }) => resource(async () => unwrap(await run(openWebSocket(config.feedUrl), {})), (ws) => ws.close(1000)) })`

**The platform already does it** (`platform`, 20)

- `Socket.isSocket` → `x instanceof WebSocket` (or `x instanceof Socket` from `node:net`)
- `Socket.Socket` (interface) → `WebSocket` (messages) or `{ readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }` (bytes)
- `Socket.Reader` → `for await (const chunk of messages(ws)) handle(chunk)`; TCP: `for await (const chunk of readable) handle(chunk)`
- `Socket.Writer` → `ws.send(data)`; close: `ws.close(1000, 'done')`; TCP: `const w = writable.getWriter(); await w.write(bytes)`
- `Socket.TlsUpgradeOptions` → `tlsConnect({ socket, servername, key: reveal(deps.tlsKey), cert, ca, passphrase: reveal(deps.tlsPass), ALPNProtocols: ['h2'], rejectUnauthorized: true })`
- `Socket.readerBytes` → `ws.binaryType = 'arraybuffer'`, then `typeof ev.data === 'string' ? new TextEncoder().encode(ev.data) : new Uint8Array(ev.data)`
- `Socket.readerString` → `messages(ws).pipeThrough(new TextDecoderStream('utf-8'))`
- `Socket.CloseEvent` → Sending: `ws.close(1000, 'bye')`. Receiving: `ws.addEventListener('close', (ev) => log(ev.code, ev.reason))`
- `Socket.isCloseEvent` → `ev.type === 'close'`
- `Socket.toChannelString` → `pair.readable.pipeThrough(new TextDecoderStream())`
- `Socket.toStream` → `messages(ws)` (recipe); TCP: `Readable.toWeb(socket)`
- `Socket.WebSocketEvent` → `MessageEvent`, `CloseEvent`, `Event`
- `Socket.WebSocketLike` → `WebSocket` (the type)
- `Socket.WebSocketClientOptions` → `new WebSocket(url, { protocols: ['chat.v1'], headers: { authorization: 'Bearer ' + reveal(deps.token) } })` on Node 24+
- `Socket.WebSocketConstructorOptions` → `string | string[] | { protocols?: string | string[]; headers?: Record<string, string> }`
- `Socket.makeWebSocket` → `const ws = await use(openWebSocket('wss://example.com/feed'))`
- `Socket.fromWebSocket` → `openWebSocket` with the constructor call swapped: `const ws = deps.dial(url)`
- `Socket.makeWebSocketChannel` → `const ws = await use(openWebSocket(url))`, then the pair from `toChannel`
- `Socket.InputTransformStream` → `{ readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }`
- `Socket.fromTransformStream` → Use the pair as it is: `const w = pair.writable.getWriter(); await w.write(bytes); for await (const chunk of pair.readable) handle(chunk)`

**The concept is gone; write this instead** (`not-needed`, 11)

- `Socket.TypeId` → Nothing to write
- `Socket.Socket` (const) → A field in the op's declared deps: `deps: { ws: WebSocket }`
- `Socket.make` → Nothing to construct in production. For a test, depend on a narrow port instead of the socket: `type Conn = { send(data: Uint8Array): void; incoming: AsyncIterable<Uint8Array>; close(): void }` and hand in a fake with `fakeDeps`
- `Socket.SocketErrorTypeId` (type) → Nothing to write
- `Socket.SocketErrorTypeId` (const) → Nothing to write
- `Socket.SocketError` → Nothing to write: there is no wrapper around the union; `errors: SocketOpenFailed | SocketCloseError` names the cases directly
- `Socket.toChannelWith` → Nothing to write: a type-parameter helper for the channel's input error
- `Socket.makeChannel` → `const { ws } = deps`, then as `toChannel`
- `Socket.WebSocket` → `const ws = await use(openWebSocket(url))`: the socket is a local variable
- `Socket.WebSocketConstructor` → `globalThis.WebSocket`; where a test must not dial, a factory in deps: `deps: { dial: (url: string) => WebSocket }`
- `Socket.layerWebSocketConstructorGlobal` → Nothing to provide: `new WebSocket(url)`

**Still open; what you write today** (`open`, 2)

- `Socket.SocketErrorReason` (const) → Q-C11-09. Today, if a socket failure must be sent to another process, a wire schema next to the classes: `const SocketFailureWire = z.discriminatedUnion('name', [z.object({ name: z.literal('SocketCloseError'), code: z.number(), reason: z.string() }), z.object({ name: z.literal('SocketOpenFailed'), kind: z.enum(['timeout', 'unknown']) })])`
- `Socket.toChannel` → Q-C30-02. Today: `const pair = { readable: messages(ws), writable: new WritableStream<Uint8Array | string>({ write: (chunk) => ws.send(chunk), close: () => ws.close(1000) }) }`; TCP needs nothing: `Duplex.toWeb(socket)` Recommended (⚑ D-45 / Q-C30-02, not decided): a recipe on "Sockets: use the runtime".

## Use these instead

- [ws](https://www.npmjs.com/package/ws): WebSocket server (and a client with custom headers, ping/pong and per-message deflate) for Node. Fits because: the server half that the platform does not have; its sockets follow the browser event API, so the same handler code runs on both sides; MIT.
- [partysocket](https://www.npmjs.com/package/partysocket): a reconnecting `WebSocket` with the standard interface: back-off, buffered sends while offline. Fits because: drop-in for `new WebSocket(url)`, so the op code does not change; reconnection stays out of your ops; MIT.
- [crossws](https://www.npmjs.com/package/crossws): one WebSocket server handler API across Node, Bun, Deno and Cloudflare Workers. Fits because: hooks are plain async functions (`open`, `message`, `close`), each a natural place to call `run(op, deps)`; MIT.

Recipes used by the rows (better-effect TypeScript, sketches against the `@better-effect/core` prototype):

```ts
import { NamedError, op } from '@better-effect/core';

class SocketOpenFailed extends NamedError('SocketOpenFailed')<{ kind: 'timeout' | 'unknown'; cause: unknown }> {}

// Open a WebSocket inside an op: resolves when the socket is open, fails typed on error or timeout.
export const openWebSocket = (url: string, openTimeout = 10_000) =>
  op<{ errors: SocketOpenFailed; deps: {} }>('openWebSocket')(async ({ fail, signal }) => {
    const timer = AbortSignal.timeout(openTimeout);
    const until = AbortSignal.any([signal, timer]);
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    try {
      await new Promise<void>((resolve, reject) => {
        ws.addEventListener('open', () => resolve(), { once: true });
        ws.addEventListener('error', () => reject(new Error('WebSocket failed before open')), { once: true });
        until.addEventListener('abort', () => reject(until.reason), { once: true });
      });
      return ws;
    } catch (cause) {
      ws.close();
      signal.throwIfAborted(); // the caller cancelled: not a failure
      return fail(new SocketOpenFailed({ kind: timer.aborted ? 'timeout' : 'unknown', cause }));
    }
  });

// Incoming messages as a Web Stream of bytes (the bridge that Q-C30-02 asks about).
export const messages = (ws: WebSocket): ReadableStream<Uint8Array> => {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      ws.addEventListener('message', (ev) =>
        controller.enqueue(typeof ev.data === 'string' ? enc.encode(ev.data) : new Uint8Array(ev.data as ArrayBuffer)));
      ws.addEventListener('close', (ev) =>
        ev.code === 1000 ? controller.close() : controller.error(new Error(`closed ${ev.code} ${ev.reason}`)));
    },
    cancel() {
      ws.close(1000);
    },
  });
};
```

The stream above buffers without a bound, like the socket itself: `WebSocket` cannot tell the peer to slow down. Put a bound on it with `buffer(stream, { capacity, overflow })` from `@better-effect/stream` (N-C08-05).

## Notes and gaps

- Cancellation: the recipe closes the socket when the op is aborted during open. After open, tie the lifetime to a block with `resource` (`await using lease = scope(); const socket = await use(lease.adopt(resource(…)))`, DL-110) or close in a `finally`.
- Open timeout uses `AbortSignal.timeout`, which runs on real time and is not controlled by `fakeClock`; that is the known issue Q-P03-04, not a new one.
- Abort semantics assumed by the recipe: throwing the abort reason while the op's `signal` is aborted settles the op as `aborted` (CONVENTIONS: `settle(op)` kinds), not as a defect. To confirm with the core semantics questions (Q-C08-xx).
- Keep-alive: browsers answer protocol pings themselves; on Node with the `ws` package, `ws.ping()` on an interval and `ws.on('pong', markAlive)` (C27 `RpcMessage.Ping` says the same).
- Typed RPC over a WebSocket is the oRPC WebSocket link (C27 `RpcClient.makeProtocolSocket`); this module is for raw frames.
- Q-C30-02 (open): a `WebSocket` is event-based and has no receive backpressure, while everything else in better-effect that moves bytes is a Web Stream (C12). Should `@better-effect/stream` ship a small bridge, say `fromWebSocket(ws, { capacity, overflow })` returning `{ readable, writable }` with a bounded receive buffer and close codes mapped to stream end or error; or is the twenty-line `ReadableStream` wrapper in the docs enough? Working assumption: recipe (shown in `socket/Socket`), no operator. Related: Q-P03-01 (stream operator scope), Q-C08-10 (stream error typing).
- Q-C11-09 (open since C11): does `NamedError` get a schema-backed variant for failures that cross a process boundary? One row here (`SocketErrorReason` const) depends on it.

---
<!-- file: api/packages/effect/socket/SocketServer.md -->

# packages/effect/socket/SocketServer → better-effect

Upstream purpose: The service interface of a socket server: its bound address and a `run` function that accepts connections forever and calls a handler with a socket for each one. Implementations (TCP, WebSocket) live in platform packages. The error is a wrapper with two reasons, failure to open the listener and anything else.

Module disposition: platform → `net.createServer` (TCP) or `WebSocketServer` from `ws` (WebSocket), with one op run per connection inside a `scope`

Package fate: see package summary (`socket/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SocketServer` | class | `platform` | `const server = createServer(); server.listen(8080); await once(server, 'listening'); await scope(async (group) => { for await (const [socket] of on(server, 'connection', { signal })) group.spawn(handleConnection(socket)) }, { onExit: 'abort' })` | `createServer` from `node:net`, `once` / `on` from `node:events`. `scope` joins and aborts the per-connection ops (CC-02). Address: `server.address()`. WebSocket: `new WebSocketServer({ port: 8080 })` from `ws` with the same loop on its `connection` event |
| `ErrorTypeId` | const | `not-needed` | Nothing to write | No runtime type-id brands (CC-08) |
| `ErrorTypeId` | type | `not-needed` | Nothing to write | No runtime type-id brands (CC-08) |
| `SocketServerOpenError` | class | `core` | `class ListenFailed extends NamedError('ListenFailed')<{ code: string \| undefined; cause: unknown }> {}`; `airlock({ classify: (cause) => new ListenFailed({ code: (cause as NodeJS.ErrnoException).code, cause }) })(() => once(server, 'listening'))` | `once` rejects when the server emits `error` first (`EADDRINUSE`, `EACCES`). At start-up many apps simply let this throw (a defect that stops the process, DL-27) |
| `SocketServerUnknownError` | class | `not-needed` | Nothing to declare: an unexpected throw is a defect and reaches `settle(op)` as `{ kind: 'defect' }` | A catch-all "unknown" failure is what defects are (DL-27) |
| `SocketServerErrorReason` | type | `core` | `ListenFailed` (the only typed case) | A union of one |
| `SocketServerError` | class | `not-needed` | Nothing to write: no wrapper around the union | Flat `NamedError` failures (CC-01) |

## You already have this

A service whose whole interface is "address" and "run". `createServer` has had both since 2009.

**In `@better-effect/core`** (`core`, 2)

- `SocketServer.SocketServerOpenError` → `class ListenFailed extends NamedError('ListenFailed')<{ code: string | undefined; cause: unknown }> {}`; `airlock({ classify: (cause) => new ListenFailed({ code: (cause as NodeJS.ErrnoException).code, cause }) })(() => once(server, 'listening'))`
- `SocketServer.SocketServerErrorReason` → `ListenFailed` (the only typed case)

**The platform already does it** (`platform`, 1)

- `SocketServer.SocketServer` → `const server = createServer(); server.listen(8080); await once(server, 'listening'); await scope(async (group) => { for await (const [socket] of on(server, 'connection', { signal })) group.spawn(handleConnection(socket)) }, { onExit: 'abort' })`

**The concept is gone; write this instead** (`not-needed`, 4)

- `SocketServer.ErrorTypeId` (const) → Nothing to write
- `SocketServer.ErrorTypeId` (type) → Nothing to write
- `SocketServer.SocketServerUnknownError` → Nothing to declare: an unexpected throw is a defect and reaches `settle(op)` as `{ kind: 'defect' }`
- `SocketServer.SocketServerError` → Nothing to write: no wrapper around the union

## Use these instead

- [ws](https://www.npmjs.com/package/ws): WebSocket server (and a client with custom headers, ping/pong and per-message deflate) for Node. Fits because: the server half that the platform does not have; its sockets follow the browser event API, so the same handler code runs on both sides; MIT.
- [crossws](https://www.npmjs.com/package/crossws): one WebSocket server handler API across Node, Bun, Deno and Cloudflare Workers. Fits because: hooks are plain async functions (`open`, `message`, `close`), each a natural place to call `run(op, deps)`; MIT.

## Notes and gaps

- Shutdown: abort the scope's signal, then `server.close()`; open connections are closed by their own ops reacting to the signal (`socket.destroy()` in a `finally`).
- HTTP-attached WebSocket servers (upgrade on an existing HTTP server) are the framework's business: Hono `upgradeWebSocket`, `@fastify/websocket` (C22 `HttpServerRequest.upgradeChannel`).
- RPC over a socket server: oRPC `@orpc/server/ws` (C27). Raw TCP and stdio RPC transports are out of scope there (Q-C27-02 covers JSON-RPC).
- On Bun and Deno the listener APIs differ (`Bun.listen`, `Deno.listen`); `crossws` gives one WebSocket handler shape across them.

---
<!-- file: api/packages/effect/socket/index.md -->

# packages/effect/socket/index → better-effect

Upstream purpose: Barrel of upstream's socket package (`effect/unstable/socket`): a transport-neutral bidirectional socket service with WebSocket and Web-Stream backings (`Socket`), a UDP socket service with multicast support (`DatagramSocket`), and the service interface of a socket server (`SocketServer`).

Module disposition: platform → `WebSocket` (global in browsers, Node 24+, Bun, Deno, Workers), `node:net` / `node:tls` with `Duplex.toWeb`, `node:dgram`; the `ws` package where a WebSocket server is needed

Package fate: not needed as a package: there is no `@better-effect/socket`. A message socket is the platform `WebSocket`; a byte socket is `node:net` / `node:tls` (or `Deno.connect`, `Bun.connect`), exposed as a Web Stream pair with `Duplex.toWeb`; UDP is `node:dgram`; servers are `net.createServer` and the `ws` package. Failures are `NamedError` values declared by the app. Whether `@better-effect/stream` adds a WebSocket bridge is Q-C30-02

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DatagramSocket` | namespace-re-export | `platform` | `const sock = createSocket({ type: 'udp4', signal }); sock.bind(41234); sock.on('message', (msg, rinfo) => handle(msg, rinfo))` | See `socket/DatagramSocket`. `createSocket` from `node:dgram` |
| `Socket` | namespace-re-export | `platform` | `const ws = await use(openWebSocket(url)); ws.send(data)`; bytes over TCP: `const { readable, writable } = Duplex.toWeb(connect({ host, port, signal }))` | See `socket/Socket` for the `openWebSocket` recipe. `connect` from `node:net`, `Duplex` from `node:stream` |
| `SocketServer` | namespace-re-export | `platform` | `const server = createServer((socket) => void handle(socket)); server.listen(8080)`; WebSocket: `new WebSocketServer({ port: 8080 })` from `ws` | See `socket/SocketServer` |

## You already have this

One abstraction over TCP, WebSocket and transform streams, so that all three can share an error wrapper. They were already three good APIs.

**The platform already does it** (`platform`, 3)

- `socket.DatagramSocket` → `const sock = createSocket({ type: 'udp4', signal }); sock.bind(41234); sock.on('message', (msg, rinfo) => handle(msg, rinfo))`
- `socket.Socket` → `const ws = await use(openWebSocket(url)); ws.send(data)`; bytes over TCP: `const { readable, writable } = Duplex.toWeb(connect({ host, port, signal }))`
- `socket.SocketServer` → `const server = createServer((socket) => void handle(socket)); server.listen(8080)`; WebSocket: `new WebSocketServer({ port: 8080 })` from `ws`

## Use these instead

- [ws](https://www.npmjs.com/package/ws): WebSocket server (and a client with custom headers, ping/pong and per-message deflate) for Node. Fits because: the server half that the platform does not have; its sockets follow the browser event API, so the same handler code runs on both sides; MIT.
- [partysocket](https://www.npmjs.com/package/partysocket): a reconnecting `WebSocket` with the standard interface: back-off, buffered sends while offline. Fits because: drop-in for `new WebSocket(url)`, so the op code does not change; reconnection stays out of your ops; MIT.
- [crossws](https://www.npmjs.com/package/crossws): one WebSocket server handler API across Node, Bun, Deno and Cloudflare Workers. Fits because: hooks are plain async functions (`open`, `message`, `close`), each a natural place to call `run(op, deps)`; MIT.

## Notes and gaps

- Package fate: not needed as a package: there is no `@better-effect/socket`. A message socket is the platform `WebSocket`; a byte socket is `node:net` / `node:tls` (or `Deno.connect`, `Bun.connect`), exposed as a Web Stream pair with `Duplex.toWeb`; UDP is `node:dgram`; servers are `net.createServer` and the `ws` package. Failures are `NamedError` values declared by the app. Whether `@better-effect/stream` adds a WebSocket bridge is Q-C30-02.
- Coherence: C23 maps `net` to platform recipes (`node:net`, `node:dns/promises`); C22 maps HTTP upgrades to `new WebSocket(url)` and framework upgrade helpers; C27 maps RPC over sockets to oRPC's WebSocket link (`@orpc/client/websocket`, `@orpc/server/ws`) and leaves raw TCP and stdio transports out of scope (Q-C27-02 for JSON-RPC). This batch adds nothing that contradicts them: a socket here is the platform object, held in `deps` and closed by `resource` (CC-05).
- Q-C30-02 (open): a `WebSocket` is event-based and has no receive backpressure, while everything else in better-effect that moves bytes is a Web Stream (C12). Should `@better-effect/stream` ship a small bridge, say `fromWebSocket(ws, { capacity, overflow })` returning `{ readable, writable }` with a bounded receive buffer and close codes mapped to stream end or error; or is the twenty-line `ReadableStream` wrapper in the docs enough? Working assumption: recipe (shown in `socket/Socket`), no operator. Related: Q-P03-01 (stream operator scope), Q-C08-10 (stream error typing).
- Docs: page suggestion "Sockets: use the runtime" (WebSocket client, TCP, UDP, servers), linked from "Streams" and "Resources and cleanup".

---
<!-- file: api/packages/effect/testing/TestClock.md -->

# packages/effect/testing/TestClock → better-effect

Upstream purpose: A clock implementation for tests in which time only moves when the test says so: `adjust` moves it forward by a duration and wakes, in order, every sleeper whose deadline has passed; `setTime` jumps to an absolute timestamp; `withLive` runs one effect against the real clock. It is installed as a layer together with a tracking scheduler, can warn when a test sleeps but never advances time, and exposes its pending sleeps for inspection.

Module disposition: package → `fakeClock()` from `@better-effect/test`, passed per run: `run(op, deps, { clock })`; `clock.advance(ms)` and `clock.setTime(time)` (surface to confirm: Q-P03-05)

Package fate: see package summary (`testing/index`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TestClock` | interface | `package` | `const clock = fakeClock()`: `clock.advance(ms)`, `clock.setTime(time)`, `clock.pending()` | `@better-effect/test` (G2). Names and whether `advance` is async are Q-P03-05; rows use the P03 reading (both return promises that resolve after due sleepers have run) ⚑ D-53 (recommended, not decided): C30:305 becomes `package` like C30:304 / C30:306 once confirmed. |
| `TestClock` | namespace | `open` | Q-P03-05. Today: start time as a constructor argument, `fakeClock({ now: new Date('2026-01-01T00:00:00Z') })`, pending sleeps as `clock.pending()`, and a stuck test caught by the runner's own timeout (`test('…', { timeout: 1_000 }, …)`) | Q-P03-05 (open since P03: `fakeClock` control surface) decides this row. DL-250 decided `pending()`. Sub-question from this batch: upstream's `Options.warningDelay` prints a warning when an op sleeps and the test never advances the clock, and `State` exposes the current timestamp and pending sleeps. Should `fakeClock` (a) expose `pending` and nothing else, leaving stalls to the test runner's timeout (assumed), or (b) also take a `stallWarningMs` option that names the op that is waiting? ⚑ D-53 (recommended, not decided): C30:305 becomes `package` like C30:304 / C30:306 once confirmed. |
| `make` | const | `package` | `const clock = fakeClock()` | A plain object; no scope to open, nothing to dispose ⚑ D-53 (recommended, not decided): C30:305 becomes `package` like C30:304 / C30:306 once confirmed. |
| `layer` | const | `not-needed` | `await run(op, deps, { clock })` | No layers (CC-08); the composition root is `wire({ … })`. The clock is ambient on the op context and set per run (DL-08, CC-04) |
| `testClockWith` | const | `not-needed` | Nothing to write: `clock` is the variable you created in the test | Upstream fetches the clock from fiber state because the test did not create it |
| `adjust` | const | `package` | `await clock.advance(60_000)` | Milliseconds (convention). Wakes sleepers in deadline order. Q-P03-05 for the exact name |
| `setTime` | const | `package` | `await clock.setTime(new Date('2026-01-01T09:00:00Z'))` | Timestamps are `Date` (convention). Q-P03-05 |
| `withLive` | const | `not-needed` | `await run(realTimeStep, deps)` (no `clock` option) for the part that needs real time | The clock is chosen per `run`, so "live" is simply a run without the fake. Inside one faked run there is no switch; split the test instead |

## You already have this

To fake time upstream you swap a clock service and a scheduler and reach both through fiber-local state. Here the clock is an argument to `run`.

**In another `@better-effect/*` package** (`package`, 4)

- `TestClock.TestClock` (interface) → `const clock = fakeClock()`: `clock.advance(ms)`, `clock.setTime(time)`, `clock.pending()`
- `TestClock.make` → `const clock = fakeClock()`
- `TestClock.adjust` → `await clock.advance(60_000)`
- `TestClock.setTime` → `await clock.setTime(new Date('2026-01-01T09:00:00Z'))`

**The concept is gone; write this instead** (`not-needed`, 3)

- `TestClock.layer` → `await run(op, deps, { clock })`
- `TestClock.testClockWith` → Nothing to write: `clock` is the variable you created in the test
- `TestClock.withLive` → `await run(realTimeStep, deps)` (no `clock` option) for the part that needs real time

**Still open; what you write today** (`open`, 1)

- `TestClock.TestClock` (namespace) → Q-P03-05. Today: start time as a constructor argument, `fakeClock({ now: new Date('2026-01-01T00:00:00Z') })`, pending sleeps as `clock.pending()`, and a stuck test caught by the runner's own timeout (`test('…', { timeout: 1_000 }, …)`)

## Use these instead

- [vitest](https://www.npmjs.com/package/vitest): test runner with `expect`, spies (`vi.spyOn(console, 'log')`) and snapshot assertions. Fits because: ops are async functions, so tests are `await run(op, deps)` plus ordinary assertions; no special test layer; MIT.

Nothing to install beyond `@better-effect/test`: `fakeClock` replaces both upstream's test clock and the runner's fake timers for code that uses the op context's `now()` / `sleep()`. Runner fake timers (`vi.useFakeTimers()`) remain the tool for third-party code that calls `setTimeout` directly.

## Notes and gaps

- Typical test: `const clock = fakeClock(); const pending = run(retry(flaky, { times: 3, delay: 1_000 }), fakeDeps({ … }), { clock }); await clock.advance(3_000); expect((await pending).ok).toBe(true)`.
- No fork is needed to advance time "while" the op runs: `run` returns a promise, so the test starts it, advances, then awaits (P03 `testclock` page).
- `timeout(op, ms)` is built on `AbortSignal.timeout`, which `fakeClock` does not control: Q-P03-04 (pre-existing). Monotonic readings under the fake: Q-C08-05 (pre-existing).
- Upstream also installs a scheduler that tracks whether woken fibers are still running, to make `adjust` wait for them. The equivalent promise here is that `advance` resolves after due sleepers and their microtasks have run; that wording is part of Q-P03-05.

---
<!-- file: api/packages/effect/testing/TestConsole.md -->

# packages/effect/testing/TestConsole → better-effect

Upstream purpose: A console implementation that prints nothing and records every call with its method name and arguments. Accessors return the recorded arguments per method (log, error, warn, info, debug, trace). It is installed as a layer in place of the console service.

Module disposition: platform → the test runner's spy on the global `console` (`vi.spyOn(console, 'log')`), or better, a logger port in `deps` faked with an array

Package fate: see package summary (`testing/index`)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TestConsole` | interface | `open` | Q-C09-06. Today (a), logger port in deps: `const lines: unknown[][] = []; await run(op, { log: { info: (...a: unknown[]) => void lines.push(a), error: (...a: unknown[]) => void lines.push(a) } }); expect(lines).toEqual([['started']])`. Today (b), global console: `const log = vi.spyOn(console, 'log').mockImplementation(() => {})` | Q-C09-06 (open since C09: is there an ambient logger on the op context, like `now` / `sleep`?) decides whether `@better-effect/test` needs a `fakeLogger()`. Sub-question from this batch: if an ambient logger exists, should `@better-effect/test` ship the recording fake (`const log = fakeLogger(); run(op, deps, { logger: log }); log.entries`)? Under the current design (CC-07: no bespoke logger; the app's logger or OTel Logs) the answer is (a) or (b) and nothing ships |
| `TestConsole` | namespace | `not-needed` | `type Entry = { method: 'log' \| 'error' \| 'warn' \| 'info' \| 'debug'; args: unknown[] }` if you record entries yourself | With a spy the same data is `log.mock.calls` |
| `make` | const | `platform` | `const log = vi.spyOn(console, 'log').mockImplementation(() => {})` | Silences and records in one line. Restore with `log.mockRestore()` or `restoreMocks: true` in the Vitest config |
| `testConsoleWith` | const | `not-needed` | Nothing to write: the spy (or the `lines` array) is a local variable in the test | No lookup of a service from fiber state |
| `layer` | const | `not-needed` | Nothing to provide: the spy patches the global; the fake logger is passed as `deps` | No layers (CC-08); the composition root is `wire({ … })` |
| `logLines` | const | `platform` | `log.mock.calls.flat()` | Upstream returns all arguments of all `console.log` calls, flattened; `mock.calls` keeps them per call, which is usually what assertions want |
| `errorLines` | const | `platform` | `vi.spyOn(console, 'error')` then `error.mock.calls.flat()` | One spy per method you care about |
| `warnLines` | const | `platform` | `vi.spyOn(console, 'warn')` then `warn.mock.calls.flat()` | See `errorLines` |
| `infoLines` | const | `platform` | `vi.spyOn(console, 'info')` then `info.mock.calls.flat()` | See `errorLines` |
| `debugLines` | const | `platform` | `vi.spyOn(console, 'debug')` then `debug.mock.calls.flat()` | See `errorLines` |
| `traceLines` | const | `platform` | `vi.spyOn(console, 'trace')` then `trace.mock.calls.flat()` | See `errorLines` |

## You already have this

A recording console with six effectful getters. An array and `push` have been recording things since ES3.

**The platform already does it** (`platform`, 7)

- `TestConsole.make` → `const log = vi.spyOn(console, 'log').mockImplementation(() => {})`
- `TestConsole.logLines` → `log.mock.calls.flat()`
- `TestConsole.errorLines` → `vi.spyOn(console, 'error')` then `error.mock.calls.flat()`
- `TestConsole.warnLines` → `vi.spyOn(console, 'warn')` then `warn.mock.calls.flat()`
- `TestConsole.infoLines` → `vi.spyOn(console, 'info')` then `info.mock.calls.flat()`
- `TestConsole.debugLines` → `vi.spyOn(console, 'debug')` then `debug.mock.calls.flat()`
- `TestConsole.traceLines` → `vi.spyOn(console, 'trace')` then `trace.mock.calls.flat()`

**The concept is gone; write this instead** (`not-needed`, 3)

- `TestConsole.TestConsole` (namespace) → `type Entry = { method: 'log' | 'error' | 'warn' | 'info' | 'debug'; args: unknown[] }` if you record entries yourself
- `TestConsole.testConsoleWith` → Nothing to write: the spy (or the `lines` array) is a local variable in the test
- `TestConsole.layer` → Nothing to provide: the spy patches the global; the fake logger is passed as `deps`

**Still open; what you write today** (`open`, 1)

- `TestConsole.TestConsole` (interface) → Q-C09-06. Today (a), logger port in deps: `const lines: unknown[][] = []; await run(op, { log: { info: (...a: unknown[]) => void lines.push(a), error: (...a: unknown[]) => void lines.push(a) } }); expect(lines).toEqual([['started']])`. Today (b), global console: `const log = vi.spyOn(console, 'log').mockImplementation(() => {})`

## Use these instead

- [vitest](https://www.npmjs.com/package/vitest): test runner with `expect`, spies (`vi.spyOn(console, 'log')`) and snapshot assertions. Fits because: ops are async functions, so tests are `await run(op, deps)` plus ordinary assertions; no special test layer; MIT.

Nothing to install beyond your test runner. `node:test` has the same facility: `const log = t.mock.method(console, 'log', () => {})`, then `log.mock.calls.map((c) => c.arguments)`.

## Notes and gaps

- Preferred style: ops do not print. They return values and emit spans (`withSpan('importUsers', op)`, `@better-effect/opentelemetry`); output happens at the edge (CLI entry, HTTP handler). Then there is little console output to assert on, and what there is goes through a port you can fake (C11 `Console`, C12 `Stdio`).
- Spying on the global console is process-wide; tests that run concurrently in one worker will see each other's output. The logger-in-deps route does not have that problem.

---
<!-- file: api/packages/effect/testing/TestSchema.md -->

# packages/effect/testing/TestSchema → better-effect

Upstream purpose: Assertion helpers for upstream's own schema library, built on `node:assert` and a property-testing library: a wrapper around a schema whose methods check that decoding or encoding a given input succeeds with an expected value or fails with an expected message, that constructing a value succeeds or fails, that generated values satisfy the schema, and that encode-then-decode round-trips; plus static helpers that compare schema definitions structurally.

Module disposition: tooling → ordinary test-runner assertions on `await run(decode(schema)(input), {})`, and `fast-check` for round-trip properties; nothing shipped by better-effect

Package fate: see package summary (`testing/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Asserts` | class | `tooling` | `const r = await run(decode(User)(input), {}); expect(r).toEqual({ kind: 'ok', value: { id: 'u1', email: 'a@b.co' } })`; round trip: `fc.assert(fc.property(arbUser, (u) => z.safeParse(User, JSON.parse(JSON.stringify(u))).success))` | Entry point upstream; here there is nothing to wrap. Structural comparison of two schema definitions has no Standard Schema equivalent (no introspection, C18 convention): compare behaviour on sample inputs instead |
| `Decoding` | class | `tooling` | Success: `expect(await run(decode(User)(input), {})).toEqual({ kind: 'ok', value: expected })`. Failure: `const r = await run(decode(User)({ id: 1 }), {}); expect(r.kind === 'ok').toBe(false); if (r.kind !== 'ok') expect(r.error.name).toBe('ParseError')` | `decode` is curried (convention) and returns an op whose failure is `ParseError` (`@better-effect/schema`). Asserting on issue messages ties the test to one validator; prefer asserting on `issues[0].path` |
| `Encoding` | class | `open` | Q-C08-11. Today, with a validator that has an explicit reverse transform, test that function directly: `expect(toWire(user)).toEqual({ id: 'u1', created_at: '2026-01-01T00:00:00.000Z' })` | Q-C08-11 (open since C08: does `@better-effect/schema` have an encode direction at all?) decides what there is to assert on. Standard Schema validates in one direction; under the working assumption encoding is a plain function you write and test like any other |

## You already have this

A fluent assertion DSL for one schema library. With Standard Schema the validator is someone else's, and `expect(result).toEqual(…)` already knows how to compare two objects.

**Tooling** (`tooling`, 2)

- `TestSchema.Asserts` → `const r = await run(decode(User)(input), {}); expect(r).toEqual({ kind: 'ok', value: { id: 'u1', email: 'a@b.co' } })`; round trip: `fc.assert(fc.property(arbUser, (u) => z.safeParse(User, JSON.parse(JSON.stringify(u))).success))`
- `TestSchema.Decoding` → Success: `expect(await run(decode(User)(input), {})).toEqual({ kind: 'ok', value: expected })`. Failure: `const r = await run(decode(User)({ id: 1 }), {}); expect(r.kind === 'ok').toBe(false); if (r.kind !== 'ok') expect(r.error.name).toBe('ParseError')`

**Still open; what you write today** (`open`, 1)

- `TestSchema.Encoding` → Q-C08-11. Today, with a validator that has an explicit reverse transform, test that function directly: `expect(toWire(user)).toEqual({ id: 'u1', created_at: '2026-01-01T00:00:00.000Z' })`

## Use these instead

- [vitest](https://www.npmjs.com/package/vitest): test runner with `expect`, spies (`vi.spyOn(console, 'log')`) and snapshot assertions. Fits because: ops are async functions, so tests are `await run(op, deps)` plus ordinary assertions; no special test layer; MIT.
- [fast-check](https://www.npmjs.com/package/fast-check): property-based testing: generators, shrinking, replay seeds. Fits because: properties are plain (async) functions, so a round-trip check is three lines around `decode(schema)`; MIT.
- [@fast-check/vitest](https://www.npmjs.com/package/@fast-check/vitest): `test.prop([...])` integration of fast-check with Vitest. Fits because: keeps property tests in the same runner and reporter as the rest; MIT.

## Notes and gaps

- Snippet dialect: valibot (`import * as z from "zod/mini"`); any Standard Schema validator works the same way through `decode(schema)(input)`.
- Arbitraries from schemas: Standard Schema cannot enumerate a schema's structure, so generators are written by hand with `fc.record({ … })` or come from the validator's own ecosystem (C08 `Arbitrary` → out-of-scope, `fast-check`).
- `@better-effect/test` `expectFailure(tag)` (G2) is the shorter spelling of the failure assertion once its exact signature is fixed; the row shows the long form so that it does not depend on it.

---
<!-- file: api/packages/effect/testing/index.md -->

# packages/effect/testing/index → better-effect

Upstream purpose: Barrel of upstream's testing utilities (`effect/testing`): a controllable clock for deterministic time (`TestClock`), a console that records what is printed (`TestConsole`), and assertion helpers for schemas (`TestSchema`).

Module disposition: package → `@better-effect/test`: `fakeClock` passed as the `clock` run option, `fakeDeps` for everything else; the test runner's own `expect` and spies

Package fate: merged into `@better-effect/test` and the test runner: `TestClock` is `fakeClock` from `@better-effect/test` (G2, DL-08); `TestConsole` is a spy or a fake logger in `deps` (ambient logger is Q-C09-06); `TestSchema` is ordinary assertions on `decode(schema)` results plus `fast-check` for round-trip properties. No separate testing package

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TestClock` | namespace-re-export | `package` | `const clock = fakeClock(); const p = run(op, deps, { clock }); await clock.advance(60_000); const r = await p` | See `testing/TestClock`. `fakeClock` from `@better-effect/test`; control surface is Q-P03-05 |
| `TestConsole` | namespace-re-export | `platform` | `const log = vi.spyOn(console, 'log').mockImplementation(() => {}); await run(op, deps); expect(log).toHaveBeenCalledWith('done')` | See `testing/TestConsole`. A logger in `deps` is the cleaner route; an ambient logger is Q-C09-06 |
| `TestSchema` | namespace-re-export | `tooling` | `expect(await run(decode(User)(input), {})).toEqual({ kind: 'ok', value: expected })` | See `testing/TestSchema`. `decode` from `@better-effect/schema`; `expect` from the test runner |

## You already have this

A test kit for the things the runtime took over: time, the console, and your schema library. Give time back to `run` and the other two are already testable.

**In another `@better-effect/*` package** (`package`, 1)

- `testing.TestClock` → `const clock = fakeClock(); const p = run(op, deps, { clock }); await clock.advance(60_000); const r = await p`

**The platform already does it** (`platform`, 1)

- `testing.TestConsole` → `const log = vi.spyOn(console, 'log').mockImplementation(() => {}); await run(op, deps); expect(log).toHaveBeenCalledWith('done')`

**Tooling** (`tooling`, 1)

- `testing.TestSchema` → `expect(await run(decode(User)(input), {})).toEqual({ kind: 'ok', value: expected })`

## Use these instead

- [vitest](https://www.npmjs.com/package/vitest): test runner with `expect`, spies (`vi.spyOn(console, 'log')`) and snapshot assertions. Fits because: ops are async functions, so tests are `await run(op, deps)` plus ordinary assertions; no special test layer; MIT.
- [fast-check](https://www.npmjs.com/package/fast-check): property-based testing: generators, shrinking, replay seeds. Fits because: properties are plain (async) functions, so a round-trip check is three lines around `decode(schema)`; MIT.
- [@fast-check/vitest](https://www.npmjs.com/package/@fast-check/vitest): `test.prop([...])` integration of fast-check with Vitest. Fits because: keeps property tests in the same runner and reporter as the rest; MIT.

## Notes and gaps

- Package fate: merged into `@better-effect/test` and the test runner: `TestClock` is `fakeClock` from `@better-effect/test` (G2, DL-08); `TestConsole` is a spy or a fake logger in `deps` (ambient logger is Q-C09-06); `TestSchema` is ordinary assertions on `decode(schema)` results plus `fast-check` for round-trip properties. No separate testing package.
- Coherence: `Clock` → ambient `now()` / `sleep()` with `fakeClock` (C08, DL-08, CC-04); `Console` → platform `console` or a logger port (C11); `Arbitrary` → `fast-check` (C08). The page "Testing" already exists in the docs plan (P03); these three modules become sections of it: "Controlling time (upstream `TestClock`)", "Capturing output (upstream `TestConsole`)", "Testing schemas (upstream `TestSchema`)".
- Open questions touched, all pre-existing: Q-P03-05 (`fakeClock` surface), Q-P03-04 (`timeout` vs `fakeClock`), Q-C08-05 (monotonic time under `fakeClock`), Q-C09-06 (ambient logger).

---
<!-- file: api/packages/effect/workers/SharedMemory.md -->

# packages/effect/workers/SharedMemory → better-effect

Upstream purpose: Helpers for typed arrays whose backing store is a `SharedArrayBuffer`: type aliases for the typed-array classes and their shared variants, an availability check (the global exists and the page is cross-origin isolated), a check whether a view is shared, an allocator that creates a zero-filled shared array of a given length and throws a descriptive error when shared memory is unavailable, and a schema that passes shared arrays through worker messages unchanged.

Module disposition: platform → `new Int32Array(new SharedArrayBuffer(bytes))`, `Atomics` for coordination, and TypeScript's generic typed arrays (`Int32Array<SharedArrayBuffer>`)

Package fate: see package summary (`workers/index`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypedArray` | type | `platform` | `type TypedArray = Int8Array \| Uint8Array \| Uint8ClampedArray \| Int16Array \| Uint16Array \| Int32Array \| Uint32Array \| Float32Array \| Float64Array \| BigInt64Array \| BigUint64Array` | TypeScript has no built-in name for this union; `ArrayBufferView` is close but includes `DataView`. One line if you need it |
| `TypedArrayConstructor` | type | `platform` | `type TypedArrayConstructor = Int32ArrayConstructor \| Float64ArrayConstructor` (list the ones you use) | Usually you call one constructor directly and need no union |
| `Shared` | type | `platform` | `Int32Array<SharedArrayBuffer>` | Typed arrays are generic over their buffer since TypeScript 5.7, so "shared" is a type argument |
| `SharedMemoryError` | class | `not-needed` | Nothing to declare: `new SharedArrayBuffer(n)` throws a `ReferenceError` where it is unavailable, which is a start-up defect (DL-27). Check once at start if you want a friendlier message | In browsers shared memory needs a cross-origin isolated page: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` |
| `isAvailable` | const | `platform` | `typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated !== false` | `crossOriginIsolated` is `undefined` outside browsers, hence `!== false` |
| `isShared` | const | `platform` | `view.buffer instanceof SharedArrayBuffer` | One expression |
| `make` | const | `platform` | `const counters = new Int32Array(new SharedArrayBuffer(length * Int32Array.BYTES_PER_ELEMENT))` | Zero-filled by specification. Coordinate with `Atomics.add(counters, 0, 1)`, `Atomics.wait` / `Atomics.notify` |
| `schema` | const | `standard` | `const SharedInt32 = z.instanceof(Int32Array).check(z.refine((a) => a.buffer instanceof SharedArrayBuffer, 'expected shared memory'))`, used as `decode(SharedInt32)(msg.counters)` | Any Standard Schema validator (valibot spelling). Shared arrays cross `postMessage` by reference with no transfer list, so the schema only checks; nothing is encoded |

## You already have this

An allocator for `SharedArrayBuffer` whose main feature is an error message about HTTP headers. The message is good; it fits in a comment.

**The platform already does it** (`platform`, 6)

- `SharedMemory.TypedArray` → `type TypedArray = Int8Array | Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array | BigInt64Array | BigUint64Array`
- `SharedMemory.TypedArrayConstructor` → `type TypedArrayConstructor = Int32ArrayConstructor | Float64ArrayConstructor` (list the ones you use)
- `SharedMemory.Shared` → `Int32Array<SharedArrayBuffer>`
- `SharedMemory.isAvailable` → `typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated !== false`
- `SharedMemory.isShared` → `view.buffer instanceof SharedArrayBuffer`
- `SharedMemory.make` → `const counters = new Int32Array(new SharedArrayBuffer(length * Int32Array.BYTES_PER_ELEMENT))`

**An open standard already does it** (`standard`, 1)

- `SharedMemory.schema` → `const SharedInt32 = z.instanceof(Int32Array).check(z.refine((a) => a.buffer instanceof SharedArrayBuffer, 'expected shared memory'))`, used as `decode(SharedInt32)(msg.counters)`

**The concept is gone; write this instead** (`not-needed`, 1)

- `SharedMemory.SharedMemoryError` → Nothing to declare: `new SharedArrayBuffer(n)` throws a `ReferenceError` where it is unavailable, which is a start-up defect (DL-27). Check once at start if you want a friendlier message

## Use these instead

- [valibot](https://www.npmjs.com/package/valibot): schemas as plain functions: `z.object`, `z.pipe`, `z.instanceof`, `z.refine`. Fits because: implements Standard Schema, so `decode(schema)` takes it as is; MIT.

Nothing to install: `SharedArrayBuffer`, typed arrays and `Atomics` are language built-ins. `valibot` appears only because one row shows a validator for a shared array.

## Notes and gaps

- Shared memory is the one thing that is not copied between threads. Everything read or written through it by more than one thread needs `Atomics` operations (or a lock built from `Atomics.wait` / `Atomics.notify`); `@better-effect/sync` primitives are per-thread and do not span workers.
- Node and Deno have `SharedArrayBuffer` unconditionally; Cloudflare Workers do not have threads.

---
<!-- file: api/packages/effect/workers/Transferable.md -->

# packages/effect/workers/Transferable → better-effect

Upstream purpose: Bookkeeping for transferable objects in worker messages: a collector service that accumulates the buffers and ports encountered while a message is being encoded, so that they can be handed to `postMessage` as the transfer list; a schema wrapper that registers transferables derived from a value during encoding; and ready-made wrappers for image data, message ports and byte arrays.

Module disposition: platform → the transfer list, the second argument of `postMessage(value, transfer)` (and of `structuredClone(value, { transfer })`), written at the call site

Package fate: see package summary (`workers/index`)

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Collector` | class | `not-needed` | `const transfer: Transferable[] = [frame.pixels.buffer, replyPort]; worker.postMessage(frame, transfer)` | No service tags (CC-03, CC-08). The list is an array you write next to the message |
| `makeCollectorUnsafe` | const | `not-needed` | `const transfer: Transferable[] = []` | An array |
| `makeCollector` | const | `not-needed` | `const transfer: Transferable[] = []` | The same array, without the effect around it |
| `addAll` | const | `platform` | `transfer.push(...buffers)` | `Array.prototype.push` |
| `getterAddAll` | const | `not-needed` | A function per message type: `const transferOf = (f: Frame): Transferable[] => [f.pixels.buffer]` | Upstream hooks the collection into schema encoding; here messages are not schema-encoded before `postMessage` (structured clone carries `Date`, `Map`, `Uint8Array` as they are) |
| `Transferable` | interface | `not-needed` | Nothing to declare: `Transferable` is already a DOM / Node type for the objects themselves | Upstream's interface is the wrapped-schema type |
| `schema` | const | `not-needed` | `worker.postMessage(frame, transferOf(frame))` with `transferOf` as above | Validate on arrival instead: `decode(Frame)(ev.data)` in the receiver (`@better-effect/schema`) |
| `ImageData` | const | `platform` | `worker.postMessage(img, [img.data.buffer])` | Moves the pixel buffer; `img.data` is detached (length 0) in the sender afterwards. `createImageBitmap(img)` gives an `ImageBitmap`, which is itself transferable |
| `MessagePort` | const | `platform` | `const { port1, port2 } = new MessageChannel(); worker.postMessage({ port: port2 }, [port2])` | Ports must be transferred, they cannot be cloned |
| `Uint8Array` | const | `platform` | `worker.postMessage(bytes, [bytes.buffer])` | If `bytes` is a view into a larger buffer the whole buffer moves; copy first with `bytes.slice()` when that is not intended |

## You already have this

A context service that follows your data through a schema encoder to find its `ArrayBuffer`s. You were holding them the whole time.

**The platform already does it** (`platform`, 4)

- `Transferable.addAll` → `transfer.push(...buffers)`
- `Transferable.ImageData` → `worker.postMessage(img, [img.data.buffer])`
- `Transferable.MessagePort` → `const { port1, port2 } = new MessageChannel(); worker.postMessage({ port: port2 }, [port2])`
- `Transferable.Uint8Array` → `worker.postMessage(bytes, [bytes.buffer])`

**The concept is gone; write this instead** (`not-needed`, 6)

- `Transferable.Collector` → `const transfer: Transferable[] = [frame.pixels.buffer, replyPort]; worker.postMessage(frame, transfer)`
- `Transferable.makeCollectorUnsafe` → `const transfer: Transferable[] = []`
- `Transferable.makeCollector` → `const transfer: Transferable[] = []`
- `Transferable.getterAddAll` → A function per message type: `const transferOf = (f: Frame): Transferable[] => [f.pixels.buffer]`
- `Transferable.Transferable` → Nothing to declare: `Transferable` is already a DOM / Node type for the objects themselves
- `Transferable.schema` → `worker.postMessage(frame, transferOf(frame))` with `transferOf` as above

## Use these instead

- [piscina](https://www.npmjs.com/package/piscina): a full-featured worker-thread pool: queue limits, task priorities, transfer lists (`Piscina.move`), histograms. Fits because: promise per task, `{ signal }` per call, explicit transferables; the larger sibling of tinypool; MIT.
- [comlink](https://www.npmjs.com/package/comlink): call functions in a Web Worker as if they were local async functions (`Comlink.wrap` / `Comlink.expose`). Fits because: turns `postMessage` into promises without a schema or a protocol of your own; `Comlink.transfer(value, [buffer])` covers transferables; Apache-2.0.

Nothing to install for plain workers: the transfer list is part of `postMessage`. The two packages matter only if you already use them: `Piscina.move(buffer)` marks a task result for transfer, `Comlink.transfer(value, [buffer])` does the same for a proxied call.

## Notes and gaps

- What is transferable: `ArrayBuffer`, `MessagePort`, `ReadableStream` / `WritableStream` / `TransformStream`, `ImageBitmap`, `OffscreenCanvas` (browsers), `FileHandle` (Node). Typed arrays are not; their `.buffer` is.
- Forgetting the transfer list is not an error, only a copy. Transferring something still in use is the real bug: the sender's view becomes empty. Keep the list next to the `postMessage` call where both are visible.

---
<!-- file: api/packages/effect/workers/Worker.md -->

# packages/effect/workers/Worker → better-effect

Upstream purpose: The parent side of a worker: an object with `send` (message plus transferables) and `run` (handle each message from the worker until it stops), created by a platform service from a numeric worker id. A spawner service maps ids to native workers; a helper builds the platform service from two hooks (set up a port for a native worker, listen on it) and implements a small protocol on top: a ready signal from the worker before anything is sent, buffering until then, and a close message followed by a timeout before the worker is terminated.

Module disposition: platform → `new Worker(url, { workerData })` from `node:worker_threads` (or the Web `Worker`), `postMessage` / `message` events, `terminate()`; held with `resource`; pooled with a library (Q-C10-02)

Package fate: see package summary (`workers/index`)

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WorkerPlatform` | class | `open` | Q-C10-02. Today, one worker: `const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { tenant } })`. Today, several: `const pool = new Tinypool({ filename: workerUrl, minThreads: 2, maxThreads: 8 }); const out = await pool.run(job, { signal })` | Q-C10-02 (open since C10 `Pool`: ship a `pool` in `@better-effect/sync`, or rely on library pools?) decides this row, as it does C27 `RpcClient.makeProtocolWorker`. Upstream's platform service spawns workers by numeric id precisely so that a pool can ask for "worker 3"; without our own pool there is nothing to ask. No new question |
| `Worker` | interface | `platform` | `worker.postMessage(job, [job.buffer])`; receiving: `for await (const [msg] of on(worker, 'message', { signal })) handle(msg)` | `on` from `node:events`. One request, one reply: `worker.postMessage(job); const [reply] = await once(worker, 'message', { signal })` |
| `makeUnsafe` | const | `not-needed` | Nothing to construct: the platform `Worker` already has `postMessage` and events | Wraps a send function and a run function into upstream's worker object |
| `PlatformMessage` | type | `not-needed` | Nothing to send: messages posted before the worker has started are queued by the platform, so there is no ready signal. `worker.once('online', …)` if you want to know | Upstream's `[0]` ready / `[1, data]` envelope. The platform delivers your value as is |
| `Spawner` | interface | `not-needed` | Nothing to write | A phantom service identifier (CC-03) |
| `Spawner` | const | `not-needed` | A factory in deps where tests must not start threads: `deps: { spawnWorker: () => Worker }` | No service tags (CC-03, CC-08) |
| `SpawnerFn` | interface | `platform` | `const spawnWorker = (id: number) => new Worker(workerUrl, { name: 'resize-' + id })` | A function that returns a worker; the `name` shows up in traces and thread listings |
| `layerSpawner` | const | `package` | `wire({ worker: () => resource(async () => new Worker(workerUrl), (w) => w.terminate()) })` | `@better-effect/wire` builds it once and `resource` (`@better-effect/core`, CC-05) terminates it with the deps. No layers (CC-08); the composition root is `wire({ … })` |
| `CloseTimeout` | const | `platform` | `worker.postMessage({ kind: 'close' }); const t = setTimeout(() => void worker.terminate(), 5_000); worker.once('exit', () => clearTimeout(t))` | Ask, wait five seconds (upstream's default), then terminate. Put it in the `resource` release function |
| `makePlatform` | const | `not-needed` | Nothing to build: Node, Bun, Deno and browsers each ship the worker; in portable code use the Web `Worker` global (present in Bun, Deno and browsers) and `node:worker_threads` on Node | The helper upstream's per-runtime packages use to implement the platform service |

## You already have this

A ready handshake, a spawner service and a close timeout, wrapped around a constructor and three events.

**In another `@better-effect/*` package** (`package`, 1)

- `Worker.layerSpawner` → `wire({ worker: () => resource(async () => new Worker(workerUrl), (w) => w.terminate()) })`

**The platform already does it** (`platform`, 3)

- `Worker.Worker` → `worker.postMessage(job, [job.buffer])`; receiving: `for await (const [msg] of on(worker, 'message', { signal })) handle(msg)`
- `Worker.SpawnerFn` → `const spawnWorker = (id: number) => new Worker(workerUrl, { name: 'resize-' + id })`
- `Worker.CloseTimeout` → `worker.postMessage({ kind: 'close' }); const t = setTimeout(() => void worker.terminate(), 5_000); worker.once('exit', () => clearTimeout(t))`

**The concept is gone; write this instead** (`not-needed`, 5)

- `Worker.makeUnsafe` → Nothing to construct: the platform `Worker` already has `postMessage` and events
- `Worker.PlatformMessage` → Nothing to send: messages posted before the worker has started are queued by the platform, so there is no ready signal. `worker.once('online', …)` if you want to know
- `Worker.Spawner` (interface) → Nothing to write
- `Worker.Spawner` (const) → A factory in deps where tests must not start threads: `deps: { spawnWorker: () => Worker }`
- `Worker.makePlatform` → Nothing to build: Node, Bun, Deno and browsers each ship the worker; in portable code use the Web `Worker` global (present in Bun, Deno and browsers) and `node:worker_threads` on Node

**Still open; what you write today** (`open`, 1)

- `Worker.WorkerPlatform` → Q-C10-02. Today, one worker: `const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { tenant } })`. Today, several: `const pool = new Tinypool({ filename: workerUrl, minThreads: 2, maxThreads: 8 }); const out = await pool.run(job, { signal })`

## Use these instead

- [tinypool](https://www.npmjs.com/package/tinypool): a small worker-thread pool: `await pool.run(input, { signal })`. Fits because: promise per task and an `AbortSignal` per call, which is exactly what `airlock` wants; MIT.
- [piscina](https://www.npmjs.com/package/piscina): a full-featured worker-thread pool: queue limits, task priorities, transfer lists (`Piscina.move`), histograms. Fits because: promise per task, `{ signal }` per call, explicit transferables; the larger sibling of tinypool; MIT.
- [comlink](https://www.npmjs.com/package/comlink): call functions in a Web Worker as if they were local async functions (`Comlink.wrap` / `Comlink.expose`). Fits because: turns `postMessage` into promises without a schema or a protocol of your own; `Comlink.transfer(value, [buffer])` covers transferables; Apache-2.0.

## Notes and gaps

- An op that offloads CPU work: `const resize = (job: Job) => airlock({ classify: (cause) => new WorkerFailed({ phase: 'receive', cause }) })((signal) => deps.pool.run(job, { signal }))`. The pool is a dep built once in `wire` (C27 `layerProtocolWorker` shows the same).
- Typed calls instead of hand-rolled messages: `createORPCClient(new RPCLink({ port: worker }))` (`@orpc/client/message-port`) on the parent side and `new RPCHandler(router).upgrade(parentPort)` (`@orpc/server/message-port`) in the worker, the same contract as over HTTP (C27).
- Errors thrown inside a worker arrive as the `error` event on the parent; an unhandled one terminates the worker. See `workers/WorkerError`.
- TypeScript workers: Node's type stripping runs `.ts` worker files directly (C-02 runtime floor); bundlers handle `new Worker(new URL('./worker.ts', import.meta.url))` for browsers.

---
<!-- file: api/packages/effect/workers/WorkerError.md -->

# packages/effect/workers/WorkerError → better-effect

Upstream purpose: The error type of the worker modules: one wrapper class carrying a reason, with four reason classes (spawn or setup failed, sending a message failed, receiving or handling a message failed, unknown), each holding a message and a cause; a guard; and a schema for the reason union so that worker errors can be serialised.

Module disposition: core → one app-declared `NamedError` failure with a `phase` field, produced by `airlock` around the worker call; unexpected throws stay defects (DL-27)

Package fate: see package summary (`workers/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write | No runtime type-id brands (CC-08) |
| `isWorkerError` | const | `core` | `if (r.kind === 'failure' && r.error.name === 'WorkerFailed') …` | Narrow by `name` (CC-01) |
| `WorkerSpawnError` | class | `core` | `new WorkerFailed({ phase: 'spawn', cause })`, from the worker's first `error` event (bad URL, syntax error in the worker file) | `class WorkerFailed extends NamedError('WorkerFailed')<{ phase: 'spawn' \| 'send' \| 'receive'; cause: unknown }> {}` |
| `WorkerSendError` | class | `core` | `try { worker.postMessage(job, transfer) } catch (cause) { return fail(new WorkerFailed({ phase: 'send', cause })) }` | `postMessage` throws `DataCloneError` for values that cannot be cloned (functions, class instances with private state) |
| `WorkerReceiveError` | class | `core` | `new WorkerFailed({ phase: 'receive', cause })`, from the `error` or `messageerror` event while waiting for a reply | `once(worker, 'message')` rejects when the worker emits `error` first |
| `WorkerUnknownError` | class | `not-needed` | Nothing to declare: an unclassified throw is a defect, `settle(op)` reports `{ kind: 'defect' }` | DL-27 |
| `WorkerErrorReason` | type | `core` | `WorkerFailed['phase']`, that is `'spawn' \| 'send' \| 'receive'` | A field, not a class hierarchy |
| `WorkerErrorReason` | const | `open` | Q-C11-09. Today: a failure that happened inside the worker travels as plain data, `parentPort.postMessage({ ok: false, error: { name: e.name, message: e.message } })`, and the parent rebuilds it: `return fail(new ResizeFailed(reply.error))` | Q-C11-09 (open since C11): does `NamedError` get a schema-backed variant for failures that cross a process boundary? Structured clone keeps `Error` name and message but drops class identity and `name` prototypes, so some explicit wire shape is needed either way |
| `WorkerError` | class | `core` | `class WorkerFailed extends NamedError('WorkerFailed')<{ phase: 'spawn' \| 'send' \| 'receive'; cause: unknown }> {}` | Flat; no `reason` wrapper (CC-01). With a pool library the phases collapse into one rejected promise and `airlock` maps it |

## You already have this

Four reasons and a wrapper, one of which is "unknown". We already have a name for unknown errors.

**In `@better-effect/core`** (`core`, 6)

- `WorkerError.isWorkerError` → `if (r.kind === 'failure' && r.error.name === 'WorkerFailed') …`
- `WorkerError.WorkerSpawnError` → `new WorkerFailed({ phase: 'spawn', cause })`, from the worker's first `error` event (bad URL, syntax error in the worker file)
- `WorkerError.WorkerSendError` → `try { worker.postMessage(job, transfer) } catch (cause) { return fail(new WorkerFailed({ phase: 'send', cause })) }`
- `WorkerError.WorkerReceiveError` → `new WorkerFailed({ phase: 'receive', cause })`, from the `error` or `messageerror` event while waiting for a reply
- `WorkerError.WorkerErrorReason` (type) → `WorkerFailed['phase']`, that is `'spawn' | 'send' | 'receive'`
- `WorkerError.WorkerError` → `class WorkerFailed extends NamedError('WorkerFailed')<{ phase: 'spawn' | 'send' | 'receive'; cause: unknown }> {}`

**The concept is gone; write this instead** (`not-needed`, 2)

- `WorkerError.TypeId` → Nothing to write
- `WorkerError.WorkerUnknownError` → Nothing to declare: an unclassified throw is a defect, `settle(op)` reports `{ kind: 'defect' }`

**Still open; what you write today** (`open`, 1)

- `WorkerError.WorkerErrorReason` (const) → Q-C11-09. Today: a failure that happened inside the worker travels as plain data, `parentPort.postMessage({ ok: false, error: { name: e.name, message: e.message } })`, and the parent rebuilds it: `return fail(new ResizeFailed(reply.error))`

## Use these instead

- [tinypool](https://www.npmjs.com/package/tinypool): a small worker-thread pool: `await pool.run(input, { signal })`. Fits because: promise per task and an `AbortSignal` per call, which is exactly what `airlock` wants; MIT.
- [piscina](https://www.npmjs.com/package/piscina): a full-featured worker-thread pool: queue limits, task priorities, transfer lists (`Piscina.move`), histograms. Fits because: promise per task, `{ signal }` per call, explicit transferables; the larger sibling of tinypool; MIT.
- [comlink](https://www.npmjs.com/package/comlink): call functions in a Web Worker as if they were local async functions (`Comlink.wrap` / `Comlink.expose`). Fits because: turns `postMessage` into promises without a schema or a protocol of your own; `Comlink.transfer(value, [buffer])` covers transferables; Apache-2.0.

## Notes and gaps

- Domain failures of the work itself (`ImageTooLarge`) are not worker errors: return them from the worker as data (`{ ok: false, error }`) and re-raise them in the parent op, so the op's `errors` lists them like any other failure.
- Q-C11-09 (open since C11): does `NamedError` get a schema-backed variant for failures that cross a process boundary? One row here depends on it.

---
<!-- file: api/packages/effect/workers/WorkerRunner.md -->

# packages/effect/workers/WorkerRunner → better-effect

Upstream purpose: The worker side of the protocol: a runner that receives messages tagged with a port id (one per connected parent or tab, as with shared workers), lets a handler process each one, and can send replies with transferables to a given port; plus the request/close message envelope and the platform service that starts a runner.

Module disposition: platform → `parentPort.on('message', …)` from `node:worker_threads` (or `self.onmessage` in a Web Worker; `onconnect` ports in a shared worker), calling `run(op, deps)` per message; typed handlers via `@orpc/server/message-port`

Package fate: see package summary (`workers/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WorkerRunner` | interface | `platform` | `parentPort!.on('message', async (job: Job) => { const r = await run(resize(job), deps); parentPort!.postMessage(r, r.kind === 'ok' ? [r.value.buffer] : []) })` | The `Result` (`{ ok, value }` or `{ ok: false, error }`) is plain data and clones as is. Port ids (shared workers): `self.onconnect = (e) => { const port = e.ports[0]; port.onmessage = (m) => handle(port, m.data) }` |
| `PlatformMessage` | type | `not-needed` | Nothing to wrap: the request is the value you posted. Closing: the parent calls `worker.terminate()`, or posts `{ kind: 'close' }` and the worker answers with `parentPort!.close()` | Upstream's `[0, request]` / `[1]` envelope. `kind` discriminant for your own message unions (convention) |
| `WorkerRunnerPlatform` | class | `out-of-scope` | `new RPCHandler(router).upgrade(parentPort!)` with `RPCHandler` from `@orpc/server/message-port` and `router` built with the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) handlers (C27) | When the worker serves several typed procedures, the RPC recipe is the runner. For a single job type the three-line listener above is enough. No service tags (CC-03, CC-08); recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |

## You already have this

A service that starts a thing that calls your handler when a message arrives. Also known as an event listener.

**The platform already does it** (`platform`, 1)

- `WorkerRunner.WorkerRunner` → `parentPort!.on('message', async (job: Job) => { const r = await run(resize(job), deps); parentPort!.postMessage(r, r.kind === 'ok' ? [r.value.buffer] : []) })`

**A recipe (user-owned airlock) over a library** (`out-of-scope`, recipe (Q-P3-18), 1)

- `WorkerRunner.WorkerRunnerPlatform` → `new RPCHandler(router).upgrade(parentPort!)` with `RPCHandler` from `@orpc/server/message-port` and `router` built with the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) handlers (C27)

**The concept is gone; write this instead** (`not-needed`, 1)

- `WorkerRunner.PlatformMessage` → Nothing to wrap: the request is the value you posted. Closing: the parent calls `worker.terminate()`, or posts `{ kind: 'close' }` and the worker answers with `parentPort!.close()`

## Use these instead

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed RPC with a `MessagePort` transport (`@orpc/server/message-port`) for workers. Fits because: the same contract and the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) handlers as HTTP (C27), so a worker is one more transport and not a second RPC system; MIT.
- [comlink](https://www.npmjs.com/package/comlink): call functions in a Web Worker as if they were local async functions (`Comlink.wrap` / `Comlink.expose`). Fits because: turns `postMessage` into promises without a schema or a protocol of your own; `Comlink.transfer(value, [buffer])` covers transferables; Apache-2.0.
- [tinypool](https://www.npmjs.com/package/tinypool): a small worker-thread pool: `await pool.run(input, { signal })`. Fits because: promise per task and an `AbortSignal` per call, which is exactly what `airlock` wants; MIT.

## Notes and gaps

- With a pool library the worker file is even smaller: `export default async (job: Job) => unwrap(await run(resize(job), deps))`; the pool owns the message loop.
- Build deps once per worker, at module top level (`const deps = await wire({ … })`), not per message (RT-04 warm-container composition root applies to worker threads too).
- Streaming results from a worker: post several messages and end with a marker, or transfer a `ReadableStream` (transferable in browsers and Node); typed streaming over oRPC is Q-C27-01.

---
<!-- file: api/packages/effect/workers/index.md -->

# packages/effect/workers/index → better-effect

Upstream purpose: Barrel of upstream's worker support (`effect/unstable/workers`): the parent-side worker abstraction and its platform contract (`Worker`), the worker-side runner contract (`WorkerRunner`), worker error types (`WorkerError`), schemas that collect transferable objects while encoding messages (`Transferable`), and helpers for typed arrays in shared memory (`SharedMemory`).

Module disposition: platform → `new Worker(url)` with `postMessage(value, transferList)`, `SharedArrayBuffer` and `Atomics`; a task-pool library for CPU work; the oRPC `MessagePort` link for typed calls

Package fate: not needed as a package: there is no `@better-effect/workers`. A worker is the platform `Worker` (`node:worker_threads`, or the Web Worker global in browsers, Bun and Deno) talking through `postMessage` with a transfer list; shared memory is `SharedArrayBuffer`; a pool of workers is a library today and Q-C10-02 (ship `pool` in `@better-effect/sync`?) in the long run; typed request/response over a worker is the oRPC `MessagePort` transport of the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (C27)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SharedMemory` | namespace-re-export | `platform` | `const counters = new Int32Array(new SharedArrayBuffer(16 * Int32Array.BYTES_PER_ELEMENT)); worker.postMessage({ counters })` | See `workers/SharedMemory` |
| `Transferable` | namespace-re-export | `platform` | `worker.postMessage({ pixels }, [pixels.buffer])` | See `workers/Transferable`: the second argument of `postMessage` is the transfer list |
| `Worker` | namespace-re-export | `platform` | `const worker = new Worker(new URL('./worker.ts', import.meta.url)); worker.postMessage(job); worker.on('message', onResult)` | See `workers/Worker`. Pools: Q-C10-02 |
| `WorkerError` | namespace-re-export | `core` | `class WorkerFailed extends NamedError('WorkerFailed')<{ phase: 'spawn' \| 'send' \| 'receive'; cause: unknown }> {}` | See `workers/WorkerError` |
| `WorkerRunner` | namespace-re-export | `platform` | In the worker file: `parentPort!.on('message', async (job) => parentPort!.postMessage(await handle(job)))` | See `workers/WorkerRunner`. `parentPort` from `node:worker_threads`; in a Web Worker `self.onmessage` |

## You already have this

A platform abstraction over the platform's worker abstraction, with a handshake protocol so that both sides agree the worker exists.

**In `@better-effect/core`** (`core`, 1)

- `workers.WorkerError` → `class WorkerFailed extends NamedError('WorkerFailed')<{ phase: 'spawn' | 'send' | 'receive'; cause: unknown }> {}`

**The platform already does it** (`platform`, 4)

- `workers.SharedMemory` → `const counters = new Int32Array(new SharedArrayBuffer(16 * Int32Array.BYTES_PER_ELEMENT)); worker.postMessage({ counters })`
- `workers.Transferable` → `worker.postMessage({ pixels }, [pixels.buffer])`
- `workers.Worker` → `const worker = new Worker(new URL('./worker.ts', import.meta.url)); worker.postMessage(job); worker.on('message', onResult)`
- `workers.WorkerRunner` → In the worker file: `parentPort!.on('message', async (job) => parentPort!.postMessage(await handle(job)))`

## Use these instead

- [tinypool](https://www.npmjs.com/package/tinypool): a small worker-thread pool: `await pool.run(input, { signal })`. Fits because: promise per task and an `AbortSignal` per call, which is exactly what `airlock` wants; MIT.
- [piscina](https://www.npmjs.com/package/piscina): a full-featured worker-thread pool: queue limits, task priorities, transfer lists (`Piscina.move`), histograms. Fits because: promise per task, `{ signal }` per call, explicit transferables; the larger sibling of tinypool; MIT.
- [comlink](https://www.npmjs.com/package/comlink): call functions in a Web Worker as if they were local async functions (`Comlink.wrap` / `Comlink.expose`). Fits because: turns `postMessage` into promises without a schema or a protocol of your own; `Comlink.transfer(value, [buffer])` covers transferables; Apache-2.0.
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed RPC with a `MessagePort` transport (`@orpc/server/message-port`) for workers. Fits because: the same contract and the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) handlers as HTTP (C27), so a worker is one more transport and not a second RPC system; MIT.

## Notes and gaps

- Package fate: not needed as a package: there is no `@better-effect/workers`. A worker is the platform `Worker` (`node:worker_threads`, or the Web Worker global in browsers, Bun and Deno) talking through `postMessage` with a transfer list; shared memory is `SharedArrayBuffer`; a pool of workers is a library today and Q-C10-02 (ship `pool` in `@better-effect/sync`?) in the long run; typed request/response over a worker is the oRPC `MessagePort` transport of the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (C27).
- Coherence with C27 (`rpc`): `RpcWorker` → platform (`workerData`, first `postMessage`); `RpcClient.makeProtocolWorker` → open under Q-C10-02 (task pool today: `tinypool` / `piscina`; or one oRPC `MessagePort` link per pooled worker). This batch uses the same libraries and the same question, and adds no new one.
- Running ops in a worker: the worker file is an ordinary entry point that builds its own deps (`wire({ … })`) and calls `run(op, deps)` per message. Ops, deps and `AbortSignal`s do not cross the thread boundary; data does. Cancellation across the boundary is a message (`{ kind: 'cancel', id }`) or, with a pool, the `{ signal }` option of `pool.run`.
- Docs: page suggestion "Workers: use the runtime" (one worker, a pool, transfer lists, shared memory, typed calls via oRPC), linked from "Concurrency and cancellation".
