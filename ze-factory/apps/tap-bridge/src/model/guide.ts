export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly fix: readonly string[];
}

export type Guide = Readonly<Record<string, readonly string[]>>;

export const RUN_AGAIN = 'pnpm chat-bridge run';

export const FIXES: Guide = Object.freeze({
  gh: Object.freeze(['Type: brew install gh', 'Press Enter. Wait until it ends.']),
  login: Object.freeze([
    'Type: gh auth login',
    'Press Enter. Answer its questions. Pick GitHub.com and the browser.',
  ]),
  claude: Object.freeze([
    'Install Claude Code. The steps are at https://claude.com/claude-code',
    'Then type: claude',
    'Press Enter. Sign in once. Then leave it with Ctrl+C two times.',
  ]),
});

export const STEPS: Guide = Object.freeze({
  endpoint: Object.freeze([
    'STEP: the address of the chat',
    '  What it is: the MCP address of the chat app. A program uses it to connect to the chat.',
    '  How it looks: it starts with https:// and it usually ends with /mcp',
    '  Where it is: open the settings of the chat app. Look for MCP or Connectors. Copy the address.',
    '  What to do: paste the address below. Press Enter.',
  ]),
  roomId: Object.freeze([
    'STEP: the channel',
    '  What it is: the id of the one channel where you answer the questions.',
    '  Where it is: open that channel in the chat app. Copy the link of the channel.',
    '  The id is usually the last part of the link.',
    '  What to do: paste the id below. Press Enter.',
  ]),
  repository: Object.freeze([
    'STEP: the repository',
    '  What it is: the GitHub repository of the team, written as owner/name.',
    '  Example: better-effect/effect',
    '  What to do: type it below. Press Enter.',
  ]),
  githubToken: Object.freeze([
    'STEP: the GitHub token',
    '  What it is: a password that lets the session read and write issues of one repository. Nothing more.',
    '  1. Open https://github.com/settings/personal-access-tokens/new in a browser.',
    '  2. Repository access: pick "Only select repositories". Pick the repository of the team.',
    '  3. Permissions: set Issues to "Read and write". Set Contents to "Read-only". Leave the rest.',
    '  4. Press "Generate token". Copy the token. It starts with github_pat_',
    '  5. Paste it below. Press Enter. You will see nothing while you paste. That is correct.',
  ]),
  signIn: Object.freeze([
    'STEP: sign in to the chat',
    '  1. A long address shows below. Copy all of it into a browser.',
    '  2. Sign in as the chat member that the bridge posts as.',
    '  3. When the browser says "Signed in", come back to this window. Do nothing else.',
  ]),
  pair: Object.freeze([
    'STEP: tell the bridge who you are',
    '  1. Open the channel in the chat app, as yourself.',
    '  2. Post the code below as one message. Put no other text in the message.',
    '  3. Wait here. The bridge then takes orders only from you.',
  ]),
  ready: Object.freeze([
    'ALL SET. The bridge runs now.',
    '  Leave this window open.',
    '  The questions show in the channel. Type your answer in the channel.',
    '  To stop the bridge: press Ctrl+C in this window.',
  ]),
});

export function stepOf(key: string): readonly string[] {
  return ['', ...(STEPS[key] ?? [])];
}

function checkLines(check: Check, index: number, total: number): readonly string[] {
  const head = `CHECK ${String(index + 1)} of ${String(total)}: ${check.name}: `;
  if (check.ok) return [`${head}OK`];
  const steps = check.fix.map((line, step) => `    ${String(step + 1)}. ${line}`);
  return [`${head}MISSING`, '  DO THIS:', ...steps];
}

export function reportOf(checks: readonly Check[]): readonly string[] {
  const missing = checks.filter((check) => !check.ok).length;
  const lines = checks.flatMap((check, index) => checkLines(check, index, checks.length));
  const result =
    missing === 0
      ? 'RESULT: all checks are OK.'
      : `RESULT: ${String(missing)} of ${String(checks.length)} checks are MISSING. Do the steps above. Then run again: ${RUN_AGAIN}`;
  return [...lines, result];
}

export function allOk(checks: readonly Check[]): boolean {
  return checks.every((check) => check.ok);
}
