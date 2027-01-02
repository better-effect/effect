import { execOf } from '@better-effect/zf-host-node';
import type { Exec } from '@better-effect/zf-ports';
export function offlineExec(): Exec {
  return execOf({
    PATH: '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin',
    DOCKER_CONFIG: '/var/empty',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_TERMINAL_PROMPT: '0',
  });
}
