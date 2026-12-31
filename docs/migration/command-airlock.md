# Command airlock

`airlocks/process.ts` is the app-owned Node command recipe. The CLI writes it when a migrated file imports it. After generation, the app owns the file: edit it as needed, and later generation keeps an existing file unchanged.

```ts
import { exec } from './airlocks/process.ts';

const result = await use(exec(file, args));
```

`file` is the executable and `args` is its literal argument list. The recipe uses Node's `execFile` with the shell disabled, so it does not parse a command string. Choose a trusted executable and validate its options in your app.

On success, the op returns separate UTF-8 `stdout` and `stderr` strings, including any newlines. Stderr does not make a zero exit status fail. Node buffers both streams; its `maxBuffer` setting applies. For large output, use `spawn` and consume the streams instead.

On failure, the op returns `CommandFailed` with the executable in `file`, a numeric `exitCode` when Node observed one (otherwise `null`), captured `stderr` (or an empty string), and the native thrown value in `cause`. A missing executable therefore has a null exit code and its native `ENOENT` cause. The command runs once: failures are not retried.

The op forwards its cancellation signal to the child. Cancellation terminates the direct child and waits for its `close` event before returning the caller's abort reason. There is no forced deadline, and terminating the direct child does not guarantee that its descendants stop. A child that ignores termination can keep the op waiting.
