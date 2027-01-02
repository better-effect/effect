import { afterAll, beforeAll, expect, it } from '@rstest/core';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ProcessEntry, ProcessStep } from '../src/model/lifecycle.ts';

const GLOBAL_NAME = '__FACTORY_LIFECYCLE__';
const TASK = 'ai-sdlc/tasks/work-a-work-order.md';
const ROUTE = 'ai-sdlc/routes/run-a-sweep.md';
const TASK_LINK =
  '<a href="?process=ai-sdlc%2Ftasks%2Fwork-a-work-order.md#/workflows">Work a work order</a>';
const JOB_TASK = 'ze-factory/jobs/heal/docs/task.md';
const JOB_TASK_LINK =
  '<a href="?process=ze-factory%2Fjobs%2Fheal%2Fdocs%2Ftask.md#/workflows">Heal the process</a>';
const ROUTE_LINK =
  '<a href="?process=ai-sdlc%2Froutes%2Frun-a-sweep.md#/workflows">Choose a sweep</a>';

function steps(count: number, targets: readonly string[]): ProcessStep[] {
  return Array.from({ length: count }, (_, index) => ({
    title: `Case ${String(index + 1)}`,
    body: index === count - 1 ? `Case ${String(count)}` : `Body ${String(index + 1)}`,
    targets: index === 0 ? targets : [],
  }));
}

const INDEX: readonly ProcessEntry[] = [
  {
    file: 'AGENTS.md',
    title: 'Route an incoming request',
    category: 'Entry',
    steps: steps(2, []),
    related: [],
  },
  { file: JOB_TASK, title: 'Heal the process', category: 'Task', steps: steps(2, []), related: [] },
  { file: TASK, title: 'Work a work order', category: 'Task', steps: steps(7, []), related: [] },
  {
    file: ROUTE,
    title: 'Choose a sweep',
    category: 'Route',
    steps: steps(5, [TASK, TASK]),
    related: ['ai-sdlc/roles.md'],
  },
];

function external(file: string, text: string): string {
  return `<a href="https://github.com/better-effect/effect/blob/HEAD/${file}" target="_blank" rel="noopener noreferrer">${text} ↗</a>`;
}

function headOf(
  category: string,
  title: string,
  file: string,
  intro: string,
  range: string,
): string {
  const address = `?process=${encodeURIComponent(file)}&amp;detail=`;
  return `<nav class="workflow-trail"><a href="?#/workflows">← All workflows</a><span>${category}</span></nav><section class="box process-diagram"><div class="bar"><h2>${title}</h2><nav aria-label="Workflow detail" class="choices"><a class="" href="${address}Overview#/workflows">Overview</a><a class="on" aria-current="page" href="${address}Advanced#/workflows">Advanced</a></nav></div><p>${intro}</p><div class="bar"><span class="meta">${range}</span><div class="choices"><button disabled="">← Previous</button><button>Next →</button></div></div>`;
}

function listOf(heading: string, count: number, links: string): string {
  const rows = Array.from({ length: count }, (_, index) => {
    const place = String(index + 1);
    const body = index === count - 1 ? '' : `<p>Body ${place}</p>`;
    return `<div class="process-step"><button aria-pressed="${String(index === 0)}">${place}. Case ${place}</button>${body}${index === 0 ? links : ''}</div>`;
  });
  return `<section><h3>${heading}</h3>${rows.join('')}</section>`;
}

function captionOf(links: string): string {
  return `<div class="branch-caption" aria-live="polite"><b>1. Case 1</b><p>Body 1</p><div class="work-types">${links}</div></div>`;
}

function footOf(file: string, connections: string): string {
  return `<section><h3>Source and connections</h3><code>${file}</code>${connections}</section><p class="meta">AI SDLC · Build snapshot · ${external(file, 'Open repository source')}</p></section>`;
}

async function homePage(): Promise<string> {
  const { workflowHome } = await import('../src/view/explorer.tsx');
  return renderToStaticMarkup(workflowHome([], true));
}

async function processPage(file: string): Promise<{ head: string; tail: string }> {
  const { processExplorer } = await import('../src/view/explorer.tsx');
  const html = renderToStaticMarkup(processExplorer(file, new URLSearchParams('detail=Advanced')));
  return {
    head: html.slice(0, html.indexOf('<div class="map-frame"')),
    tail: html.slice(html.indexOf('<div class="branch-caption"')),
  };
}

beforeAll(() => {
  Reflect.set(globalThis, GLOBAL_NAME, JSON.stringify(INDEX));
});

afterAll(() => {
  Reflect.deleteProperty(globalThis, GLOBAL_NAME);
});

it('[FBW-01] [regression] the entry file and a task that the process index holds link to their pages (valid)', async () => {
  const html = await homePage();
  expect(html).toContain('<a href="?process=AGENTS.md#/workflows">How requests are routed →</a>');
  expect(html).toContain(`<div>${TASK_LINK}</div>`);
});

it('[FBW-5295-1] a job task in the docs folder of its package links to its page by its title (valid)', async () => {
  expect(await homePage()).toContain(`<div>${JOB_TASK_LINK}</div>`);
});

it('[FBW-02] a task that the process index does not hold shows its name with no link, also when a route has the same file name (exceptional)', async () => {
  const html = await homePage();
  expect(html).not.toContain('<span>run a sweep</span>');
  expect(html).not.toContain('<span>watch the team</span>');
  expect(html).toContain('<span>record a request</span>');
  expect(html).not.toContain('/blob/HEAD/');
  expect(html).not.toContain(ROUTE_LINK);
});

it('[FBW-03] [regression] the page of a route with more than four conditions and of a task with more than six steps shows its pager, the selected step, the list and the connections (valid)', async () => {
  const route = await processPage(ROUTE);
  expect(route.head).toBe(
    headOf(
      'Route',
      'Choose a sweep',
      ROUTE,
      'Check conditions in order. The first match decides what happens next.',
      '1–4 of 5 conditions',
    ),
  );
  expect(route.tail).toBe(
    [
      captionOf(`<span>${TASK_LINK}</span>`),
      listOf('Conditions in evaluation order', 5, `<div>${TASK_LINK}</div><div>${TASK_LINK}</div>`),
      footOf(
        ROUTE,
        `<h3>Supporting instructions</h3><p>${external('ai-sdlc/roles.md', 'roles')}</p>`,
      ),
    ].join(''),
  );
  const task = await processPage(TASK);
  expect(task.head).toBe(
    headOf(
      'Task',
      'Work a work order',
      TASK,
      'Follow the listed order. Conditional steps apply only when their requirements are met.',
      '1–6 of 7 steps',
    ),
  );
  expect(task.tail).toBe(
    [
      captionOf(''),
      listOf('All steps', 7, ''),
      footOf(TASK, `<h3>Called from</h3><p>${ROUTE_LINK}</p>`),
    ].join(''),
  );
});
