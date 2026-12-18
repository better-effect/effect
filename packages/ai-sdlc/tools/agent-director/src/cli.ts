import { notImplemented } from '@better-effect/kernel';

export const USAGE: string = Object.freeze(
  [
    'Usage: pnpm contribute [flags]',
    '',
    '  --setup                      ask again which harnesses, models and workers to run',
    '  --dry-run                    run the checks and the pick; write nothing and start no session',
    '  --once                       stop after one finished run',
    '  --status                     print the state of the running agent-director',
    '  --stop [now]                 ask the running agent-director to drain, or to stop now',
    '  --check-herdr                check the Herdr contract and print each field that is missing',
    '  --first <n,n>                work the listed items first',
    '  --only <n,n>                 work only the listed items',
    '  --jobs <name,name>           also run the single-job slots: sweep, watch, polish, heal',
    '  --herdr "<command>"          the command that starts herdr',
    '  --base-ref <ref>             the ref of the process files and the code (default origin/main)',
    '  --config <file>              the config file, given by the root script',
    '  --max-items <n>              stop after n items',
    '  --max-items-per-slot <n>     stop a slot after n items',
    '  --max-minutes <n>            stop after n minutes',
    '  --max-prs <n>                stop after n pull requests (0 or more)',
    '  --help, -h                   print this text',
    '',
    'Exit codes: 0 done, 1 a check failed, 2 usage, 3 not confirmed, 4 fault, 5 already running, 130 stopped twice.',
  ].join('\n'),
);

export const parseFlags: () => never = notImplemented;
export const decodeConfig: () => never = notImplemented;
export const contribute: () => never = notImplemented;
