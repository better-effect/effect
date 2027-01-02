import { useState } from 'react';

const outcomes = {
  'Failed stop': [
    'Keep watching',
    'Stay at step 4',
    'A failed SIGTERM records process-control-failed. The director may still be running. Even if the deadline passes, the manager keeps the handle until close. A stop request prevents a replacement.',
  ],
  Crash: [
    'Wait 5 seconds',
    'Return to step 3',
    'The first retry waits 5 seconds. Repeated failures double the delay up to 10 minutes. Live claims or an outage cap the delay at 60 seconds. A run that reaches the configured healthy duration resets it.',
  ],
  Resume: [
    'No delay',
    'Return to step 3',
    'The supervisor skips the retry delay. On resume or self-update the CLI can replace it before the next launch.',
  ],
  'Self-update': [
    'Wait 2 seconds',
    'Return to step 3',
    'The new process loads the updated code. If a replacement requests another update in under a minute, the supervisor uses the crash delay instead.',
  ],
  'Normal exit': [
    'Read exit code 0',
    'Stop',
    'The runner finished successfully. An interruption also ends supervision. On the first attempt, a lock conflict, usage error or declined start stops the supervisor. A failed check stops it only if no claims remain live.',
  ],
  'User stop': [
    'Cancel retries',
    'Stop',
    'Ctrl+C reaches the foreground processes. If the supervisor receives SIGTERM, it forwards it to the runner. A stop during a retry delay cancels the next launch.',
  ],
} as const;

export function Architecture() {
  const [scenario, choose] = useState<keyof typeof outcomes>('Crash');
  return (
    <div className="startup">
      <div className="startup-tree">
        <section className="origin">
          <small>1 · Start in the terminal</small>
          <strong>
            <code>pnpm contribute</code>
          </strong>
          Node opens <code>apps/cli/src/main.ts</code> with the factory configuration path.
        </section>
        <section className="role">
          <small>2 · CLI · parseCommand</small>
          <strong>Which command did you run?</strong>
          For an interactive start, review missing tools and sign in when prompted. The CLI stays
          open and launches <code>supervisor-main.ts</code> after setup.
        </section>
        <section className="parent">
          <small>3 · Start, --once or --setup</small>
          <strong>Apply supervisor policy</strong>
          Listen for stops, check the checkout and prepare the restart count. On renewal, the
          supervisor exits with 78. The CLI checks the handover and starts its replacement.
        </section>
        <section className="startup-branch direct">
          <small>From 2 · Direct command</small>
          <strong>Skip supervision</strong>
          Doctor, install, update, help, status, stop, report, check-core, cleanup, login, dry-start
          and dry-run run once. Invalid combinations print usage and exit.
        </section>
        <section className="parent launch">
          <small>4 · Process manager · startDirector</small>
          <strong>Launch one director</strong>
          The manager runs <code>director-main.ts</code> in a child Node process. Both branches
          below now run at the same time.
        </section>
        <section className="child">
          <small>5 · Child process · directorStart</small>
          <strong>Recover before taking work</strong>
          Check configuration and acquire the home lock. Reconcile saved claims, sessions and
          detached work. An accepted order needs evidence before a resend.
          <div className="work-branches">
            <div>
              <b>Workers</b>Claim issues and send work orders.
            </div>
            <div>
              <b>Jobs</b>Check due times and take leases for job orders.
            </div>
          </div>
          <p>Both use herdr-core sessions for agent work.</p>
          <strong>Detached commands</strong>
          The heavy queue can adopt a surviving prepare or gate command. It checks identity before
          collecting results.
          <details>
            <summary>What if the supervisor disappears?</summary>
            An eligible director can take over after a parent change if renewal is enabled, cleanup
            succeeded and nobody requested a stop.
          </details>
        </section>
        <section className="startup-branch parent">
          <small>From 4 · Parent process · supervise</small>
          <strong>Observe the director</strong>
          The manager reports launch failure or confirmed close. The supervisor decides when to
          retry. Choose an example to trace the outcome.
          <div className="exits" role="group" aria-label="Supervisor decisions after step 4">
            {Object.entries(outcomes).map(([key, [action, result]]) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === scenario}
                onClick={() => choose(key as keyof typeof outcomes)}
              >
                <b>{key}</b>
                <span>{action}</span>
                <b>
                  {result === 'Stop' ? '■ ' : result.startsWith('Stay') ? '● ' : '↰ '}
                  {result}
                </b>
              </button>
            ))}
          </div>
          <div aria-live="polite">{outcomes[scenario][2]}</div>
        </section>
      </div>
    </div>
  );
}
