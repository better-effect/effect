import { QueryClient } from '@tanstack/react-query';
import { timeout } from '@better-effect/core';
import { airlock, airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import { BoardError } from './board-error.ts';
import type { Catalog, Workspace, Profile } from '../model/workflow.ts';
import type { History } from '../model/history.ts';
import { API_PREFIX } from '../config.ts';
export type WorkspaceReader = (
  paint: () => void,
  picker: boolean,
  profiles: readonly Profile[],
  number?: number,
) => Workspace;
const TIMER_TIMEOUT_MS = 5000;
const WORKSPACE_TIMEOUT_MS = 180000;
export function observeWorkspace(): SyncResult<WorkspaceReader, BoardError> {
  const classify = (err: unknown): BoardError => new BoardError({ message: errorMessage(err) });
  return airlockSync(() => {
    const reader = airlock({ classify, retryOnError: false });
    let snapshot: Workspace = {};
    let deadline = 0;
    const catalogShape = (v: unknown): v is Catalog =>
      isRecord(v) &&
      Array.isArray(v['issues']) &&
      Array.isArray(v['priorities']) &&
      Array.isArray(v['order']) &&
      isRecord(v['routes']) &&
      typeof v['at'] === 'number';
    const request = (verify: boolean, profiles: readonly Profile[]) =>
      reader(async (signal) => {
        const query = new URLSearchParams();
        if (verify) {
          query.set('verify', '1');
          for (const slot of profiles) {
            query.append('slot', slot.id);
            query.append('model', slot.model);
          }
        }
        const response = await fetch(`${API_PREFIX}/catalog?${query.toString()}`, {
          cache: 'no-store',
          redirect: 'error',
          signal,
        });
        const value: unknown = response.ok ? await response.json() : undefined;
        return catalogShape(value) ? value : undefined;
      });
    let pending: Promise<void> | undefined;
    let retry = 0;
    let verifiedKey = '';
    const refresh = async (
      paint: () => void,
      verify: boolean,
      profiles: readonly Profile[],
    ): Promise<void> => {
      const result = await timeout(request(verify, profiles), WORKSPACE_TIMEOUT_MS)({});
      const catalog = result.kind === 'ok' ? result.value : undefined;
      snapshot = catalog ? { catalog, catalogError: false } : { ...snapshot, catalogError: true };
      if (verify && catalog) verifiedKey = JSON.stringify(profiles);
      if (verify) retry = Date.now() + (catalog ? 0 : 30000);
      else deadline = Date.now() + (catalog ? 120000 : 30000);
      pending = undefined;
      paint();
    };
    let timer: Workspace = {};
    let timerRead: Promise<void> | undefined;
    let itemRead: Promise<void> | undefined;
    let timerDue = 0;
    const readTimer = reader(async (signal) => {
      const response = await fetch(`${API_PREFIX}/timer`, {
        signal,
        cache: 'no-store',
        redirect: 'error',
      });
      const v: unknown = response.ok ? await response.json() : undefined;
      if (
        !isRecord(v) ||
        typeof v['startId'] !== 'string' ||
        typeof v['startedAt'] !== 'string' ||
        typeof v['minutes'] !== 'number' ||
        v['minutes'] <= 0
      )
        return undefined;
      return { startId: v['startId'], startedAt: v['startedAt'], minutes: v['minutes'] };
    });
    const refreshTimer = async (paint: () => void) => {
      const result = await timeout(readTimer, TIMER_TIMEOUT_MS)({});
      timer = result.kind === 'ok' && result.value ? { localTimer: result.value } : {};
      timerRead = undefined;
      timerDue = Date.now() + 60000;
      paint();
    };
    let item: number | undefined;
    const histories = new QueryClient();
    let history: Workspace = {};
    let due = 0;
    let token = 0;
    const loadHistory = (id: number) =>
      reader(async (signal) => {
        const response = await fetch(`${API_PREFIX}/history?number=${String(id)}`, {
          cache: 'no-store',
          redirect: 'error',
          signal,
        });
        const data: unknown = response.ok ? await response.json() : undefined;
        const valid = (value: unknown): value is History =>
          isRecord(value) &&
          isRecord(value['entry']) &&
          value['entry']['number'] === id &&
          Array.isArray(value['entry']['events']);
        return valid(data) ? data : undefined;
      });
    const readHistory = async (id: number, paint: () => void, requestID: number) => {
      const result = await histories.query({
        queryKey: ['history', id],
        queryFn: async () => timeout(loadHistory(id), WORKSPACE_TIMEOUT_MS)({}),
        retry: false,
        gcTime: 60000,
      });
      if (requestID !== token) return;
      history =
        result.kind === 'ok' && result.value
          ? { history: result.value }
          : { ...history, historyError: true };
      itemRead = undefined;
      due = Date.now() + 60000;
      paint();
    };
    const refreshCatalog = (paint: () => void, picker: boolean, profiles: readonly Profile[]) => {
      if (!pending) {
        if (Date.now() >= deadline) pending = refresh(paint, false, profiles);
        else if (
          picker &&
          snapshot.catalog &&
          (snapshot.catalog.verified !== true || verifiedKey !== JSON.stringify(profiles)) &&
          Date.now() >= retry
        )
          pending = refresh(paint, true, profiles);
      }
    };
    return (paint: () => void, picker: boolean, profiles: readonly Profile[], number?: number) => {
      if (!timerRead && picker && number === undefined && Date.now() >= timerDue) {
        timerDue = Infinity;
        timerRead = refreshTimer(paint);
      }
      if (number !== item) {
        itemRead = undefined;
        item = number;
        token++;
        history = {};
        due = 0;
      }
      if (!itemRead && number !== undefined && Date.now() >= due) {
        due = Infinity;
        itemRead = readHistory(number, paint, ++token);
      }

      refreshCatalog(paint, picker, profiles);
      return { ...snapshot, ...history, ...timer };
    };
  }, classify);
}
export function appearance(): SyncResult<void, BoardError> {
  const classify = (err: unknown): BoardError => new BoardError({ message: errorMessage(err) });
  return airlockSync(() => {
    const root = document.documentElement;
    const theme = (light: boolean): void => {
      root.dataset['theme'] = light ? 'light' : 'dark';
      const switcher = document.getElementById('theme');
      switcher?.setAttribute(
        'aria-label',
        light ? 'Switch to dark theme' : 'Switch to light theme',
      );
      switcher?.setAttribute('title', light ? 'Switch to dark theme' : 'Switch to light theme');
    };
    const saved = airlockSync(() => localStorage.getItem('ze-factory.theme'), classify);
    theme(saved.kind === 'ok' && saved.value === 'light');
    const toggle = (open: boolean): void => {
      root.classList.toggle('toggle', open);
      document
        .getElementById('menu')
        ?.setAttribute(
          'aria-expanded',
          String(matchMedia('(max-width: 860px)').matches ? open : !open),
        );
    };
    toggle(false);
    document.addEventListener(
      'click',
      (event) => {
        if (!(event.target instanceof Element)) return;

        const panel = event.target.closest('#data');
        if (
          panel instanceof HTMLElement &&
          event.target.closest('.map-frame a,.map-card button,.director-explorer button')
        ) {
          const { scrollX: left, scrollY: top } = globalThis;
          const minimum = Math.max(0, window.innerHeight - panel.getBoundingClientRect().top);
          panel.style.minHeight = `${String(minimum)}px`;
          requestAnimationFrame(() => {
            if (panel.isConnected) window.scrollTo({ left, top, behavior: 'instant' });
          });
        }
        if (event.target.closest('#tabs a, #pulse a, .pager a')) window.scrollTo(0, 0);
        if (event.target.closest('#theme')) {
          theme(root.dataset['theme'] !== 'light');
          airlockSync(() => {
            localStorage.setItem('ze-factory.theme', root.dataset['theme'] ?? 'dark');
          }, classify);
        }
        if (event.target.closest('#menu')) toggle(!root.classList.contains('toggle'));
        else if (matchMedia('(max-width: 860px)').matches) toggle(false);
      },
      true,
    );
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') toggle(false);
    });
  }, classify);
}
