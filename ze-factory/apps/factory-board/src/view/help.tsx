import type { ReactNode } from 'react';

import type { TabName } from './route.ts';

export type Topic = Exclude<TabName, 'how-it-works'>;
type Lesson = readonly [question: string, explanation: string, next: string, page: string];
export const lessons: Readonly<Record<Topic, Lesson>> = Object.freeze({
  architecture: Object.freeze([
    'Why are there two Node processes?',
    'The supervisor waits while the runner works. If the runner crashes, the supervisor can launch a replacement.',
    'Open Factory startup to explore the two branches of step 4.',
    'Factory startup',
  ] as const),
  journey: Object.freeze([
    'What happens after I open an issue?',
    'Follow a change from the first report to a merge. Choose an outcome to see the next step.',
    'Select Journey beside an issue or pull request to see its recorded path.',
    'Work history',
  ] as const),
  director: Object.freeze([
    'Who runs the workers?',
    'Each machine has its own director. It checks local limits and starts work for available workers. Machines coordinate through reservations on GitHub.',
    'If work stops, check the last report and the limit for that machine.',
    'Director',
  ] as const),
  overview: Object.freeze([
    'Where do I start?',
    'The factory turns requests into changes. A request is an issue. A worker takes one step, records what happened and leaves the next step for someone else.',
    'Start with Needs attention. The middle card shows where work is piling up. The last card shows how many workers are busy or free.',
    'Overview',
  ] as const),
  attention: Object.freeze([
    'What needs me right now?',
    'Waiting for people lists work that needs an answer, approval or a person to finish the change. Other blockers include problems a worker may be able to fix.',
    'Open the linked issue and read the latest request before replying on GitHub. For a warning, open Evidence to see what triggered it.',
    'Needs attention',
  ] as const),
  issues: Object.freeze([
    'What does an issue tell me?',
    'An issue describes a request or a problem. The stage shows the next kind of work. Priority tells the picker which similar request is more urgent.',
    'Blocked by counts things this issue is waiting for. Blocks counts other issues waiting for this one. Fixing one blocker can free several others.',
    'Issues',
  ] as const),
  workflows: Object.freeze([
    'How does a request become a finished change?',
    'A worker writes a plan. Someone else checks it. If a new test is needed, a worker shows it fails first (Red). Another makes it pass (Green). After review, the change can join the main code (Merge).',
    'Choose a stage to see its work. A work type describes the request, such as a bug fix. A workflow describes how it gets done. Several types can follow the same steps.',
    'Workflows',
  ] as const),
  picker: Object.freeze([
    'Who chooses the next task?',
    'Each computer runs its own agent director. When a worker is free, the director asks the picker to find suitable work. The worker reserves one task so others can move on.',
    'Read from the top. Gray rows explain what got skipped. An urgent fix can wait if it is blocked. A nearly finished change with failing automatic checks can go first.',
    'Picker',
  ] as const),
  prs: Object.freeze([
    'What is a pull request?',
    'A pull request (PR) shows the proposed changes. A draft is still being prepared. Automatic checks (CI) test the change. A reviewer checks whether it solves the problem.',
    'Open the PR to see what failed or who asked for changes. A new version may need fresh approval even if an earlier version passed.',
    'Pull requests',
  ] as const),
  questions: Object.freeze([
    'Who needs an answer?',
    'These issues are waiting for a person. For example, a worker might ask which customers should see a new button. GitHub marks the issue with wait:owner.',
    'Read the latest question on the issue and reply there. A choice that needs your answer also appears in Decisions.',
    'Questions',
  ] as const),
  decisions: Object.freeze([
    'How is a decision different from a question?',
    'A decision records a choice between options. For example, should the button be public or private? Two AI reviewers can recommend an option. A person makes the final call.',
    'Look in Questions for decisions that need your input. A decision can finish without changing any code.',
    'Decisions',
  ] as const),
  contributors: Object.freeze([
    'How many people and workers are involved?',
    'One contributor can run several computers. Each computer can run several workers at once. That is why the worker count can be higher than the contributor count.',
    'Open Contributors and find a busy worker to see the issue and step. Open the computer name for its latest report.',
    'Contributors',
  ] as const),
  runners: Object.freeze([
    'What is running on each computer?',
    'A runner is the program that manages workers on one computer. A slot is space for one worker. Idle means available. Expired means the last reservation ran out.',
    'Check the last report before assuming a worker stopped. A missing start or stop message means the board has only part of the story.',
    'Runners',
  ] as const),
  jobs: Object.freeze([
    'What happens in the background?',
    'Some workers do regular chores, like checking for work that needs attention. These are jobs. The holder is the worker responsible for a job right now.',
    'Lease left shows how long that reservation lasts without another update. Nobody means the board sees no current holder.',
    'Jobs',
  ] as const),
  claims: Object.freeze([
    'How do workers avoid doing the same job twice?',
    'A claim is a temporary reservation for one step. The worker checks in to keep it. A release lets another worker take over. Releasing work does not mean the issue is finished.',
    'If a reservation expires, the picker checks again before letting someone else take it. Compare the latest claim and release for the same issue.',
    'Claims',
  ] as const),
  runs: Object.freeze([
    'What did a worker actually do?',
    'A run is one attempt at a step. Handed off means another step can begin. Blocked means something is missing. Failed means the attempt ran into a problem.',
    'Select a run to see its recorded updates. Several runs can belong to one issue.',
    'Runs',
  ] as const),
  events: Object.freeze([
    'How can I retrace what happened?',
    'Each event is one recorded update. A claim starts a reservation. A release ends it. The newest updates appear first.',
    'Follow the same issue number from an earlier row to a newer one. Times use UTC so reports from different computers line up.',
    'Events',
  ] as const),
  analytics: Object.freeze([
    'What do the last 24 hours tell me?',
    'A trace is a report from one run. Ten reports can describe ten attempts on the same issue. Tokens measure how much text the model processed.',
    'Compare completed, blocked and failed attempts. Unknown means some information was missing, so reported cost can be incomplete.',
    'Analytics',
  ] as const),
  diagnostics: Object.freeze([
    'Does a warning mean something broke?',
    'A warning means the board spotted something worth checking. For example, a worker may have stopped sending updates. A delayed report can look similar.',
    'Start with High. Open the evidence and check when it was recorded. The suggested action explains what to look for next.',
    'Diagnostics',
  ] as const),
  concepts: Object.freeze([
    'What do the short names mean?',
    'The board uses the same names as the workers and GitHub so you can match a row to the original report.',
    'Look up a term from the board here.',
    'Glossary',
  ] as const),
});

export const chapters: readonly (readonly [string, readonly Topic[]])[] = Object.freeze([
  Object.freeze([
    'Start here',
    Object.freeze(['overview', 'attention', 'questions', 'decisions'] as const),
  ] as const),
  Object.freeze([
    'Follow a change',
    Object.freeze(['journey', 'issues', 'workflows', 'prs'] as const),
  ] as const),
  Object.freeze([
    'Meet the workers',
    Object.freeze([
      'architecture',
      'contributors',
      'runners',
      'director',
      'picker',
      'claims',
      'jobs',
    ] as const),
  ] as const),
  Object.freeze([
    'Look back',
    Object.freeze(['runs', 'events', 'analytics', 'diagnostics', 'concepts'] as const),
  ] as const),
]);

const terms: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze([
    'Agent director',
    'The part of each runner that checks for free workers, asks the picker for work and follows each attempt until it ends.',
  ] as const),
  Object.freeze([
    'Availability',
    'Whether work can start now. A missing answer or another unfinished issue can make it wait.',
  ] as const),
  Object.freeze([
    'Bottleneck',
    'A stage where work is getting stuck. Open it to see which items are flagged and why.',
  ] as const),
  Object.freeze([
    'Claim and lease',
    'A worker reserves a step by claiming it. The lease is how long the reservation lasts. A regular check-in, called a heartbeat, extends it.',
  ] as const),
  Object.freeze([
    'Decision',
    'A choice between options. An open decision can delay review even when the author can still work.',
  ] as const),
  Object.freeze([
    'Head and approval',
    'The head is the latest version of a proposed change. Approval applies to the version the reviewer checked.',
  ] as const),
  Object.freeze([
    'Issue and PR',
    'An issue describes what needs doing. A pull request (PR) shows the proposed change.',
  ] as const),
  Object.freeze([
    'Picker',
    'The rules each runner uses to choose work. A task is eligible when that particular worker is allowed and able to do it.',
  ] as const),
  Object.freeze([
    'Priority',
    'Hotfix is the most urgent, followed by P0 through P3. P3 stays parked unless another open issue depends on it. A missing priority counts as P2. The picker also checks how close work is to finishing.',
  ] as const),
  Object.freeze([
    'Red and Green',
    'Red means writing a test that shows the problem. Green means changing the product so the test passes.',
  ] as const),
  Object.freeze([
    'Run and trace',
    'One attempt at a step is a run. Its saved report is a trace.',
  ] as const),
  Object.freeze([
    'Stage and step',
    'A stage is a part of the workflow, like review. A step is one task in that stage, like checking a test. A work order tells the worker which step to take.',
  ] as const),
  Object.freeze([
    'Worker and slot',
    'The worker is the agent doing a task. A slot is a place on a computer where one worker can run.',
  ] as const),
]);
export function glossary(): ReactNode {
  return (
    <dl className="terms">
      {terms.map(([name, meaning]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
  );
}
