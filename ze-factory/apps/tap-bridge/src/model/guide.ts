export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly fix: readonly string[];
}

export type Guide = Readonly<Record<string, readonly string[]>>;

export const RUN_AGAIN = 'pnpm chat-bridge';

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
    '  You do this one time on this computer. The bridge keeps the address.',
    '  1. Open the chat app (TAP).',
    '  2. Open "Workspace Settings". Stay on the first tab, "General".',
    '  3. Go down to the group "MCP Server". The row is "Harness endpoint".',
    '  4. Press the button "Copy URL". The button "Copy command" works too.',
    '  5. Come back to this window. Paste. Press Enter.',
  ]),
  repository: Object.freeze([
    'STEP: the repository',
    '  The bridge could not read the repository from this folder.',
    '  Type the GitHub repository of the team as owner/name. Example: better-effect/effect',
    '  Press Enter.',
  ]),
  workspace: Object.freeze([
    'STEP: pick the workspace',
    '  The bridge member is in more than one workspace. Pick the one of the team.',
  ]),
  channels: Object.freeze([
    'STEP: the channels',
    '  The bridge looks for three channels: one that ends with -desk, one with -status, one with -runners.',
    '  It makes each channel that it does not find. You do nothing here.',
  ]),
  channel: Object.freeze([
    'STEP: pick the desk channel',
    '  More than one channel ends with -desk. Pick the one where you answer the questions.',
  ]),
  section: Object.freeze([
    '  NOTE: the bridge cannot put a channel into a section of the sidebar.',
    '  In the chat app, drag each new channel into the section of the repository. One time.',
  ]),
  window: Object.freeze([
    'NOTE: the desk terminal will not show as a tab in the herdr app.',
    '  Cause: this command does not run in a terminal of the herdr app, and no other terminal is in a space of the app.',
    '  To see it as a tab: stop the bridge with Ctrl+C. Open a terminal inside the herdr app. Run pnpm chat-bridge there.',
    '  To see it right now with no restart, type: hc attach tap-desk',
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
