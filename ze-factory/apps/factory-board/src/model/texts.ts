import { BOARD_CONFIG } from '../config.ts';

const SECOND_MS = 1000;
const MINUTE_S = 60;
const HOUR_S = 3600;
const DAY_S = 86_400;
const CLOCK_START = 11;
const CLOCK_END = 19;
const MINUTE_END = 16;
const PAD = 2;

export function digits(count: number): string {
  return count.toLocaleString('en-US').replaceAll(',', ' ');
}

export function issueURL(issue: number): string {
  return `https://github.com/${BOARD_CONFIG.repo}/issues/${String(issue)}`;
}

function part(count: number, unit: string): string {
  return count > 0 ? ` ${String(count)} ${unit}` : '';
}

export function durationText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / SECOND_MS));
  const days = Math.floor(total / DAY_S);
  const hours = Math.floor((total % DAY_S) / HOUR_S);
  const minutes = Math.floor((total % HOUR_S) / MINUTE_S);
  if (days > 0) return `${String(days)} d${part(hours, 'h')}`;
  if (hours > 0) return `${String(hours)} h${part(minutes, 'min')}`;
  return minutes > 0 ? `${String(minutes)} min` : `${String(total)} s`;
}

function pad(count: number): string {
  return String(count).padStart(PAD, '0');
}

export function countdownText(untilMs: number, now: number): string {
  const seconds = Math.trunc((untilMs - now) / SECOND_MS);
  const left = Math.abs(seconds);
  const sign = seconds < 0 ? '-' : '';
  if (left >= DAY_S) return `${sign}${durationText(left * SECOND_MS)}`;
  const hours = Math.floor(left / HOUR_S);
  const minutes = Math.floor((left % HOUR_S) / MINUTE_S);
  const rest = pad(left % MINUTE_S);
  return hours > 0
    ? `${sign}${String(hours)}:${pad(minutes)}:${rest}`
    : `${sign}${String(minutes)}:${rest}`;
}

function clock(at: string | number, end: number): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '-' : date.toISOString().slice(CLOCK_START, end);
}

export function hhmm(at: string | number): string {
  return clock(at, MINUTE_END);
}

export function hhmmss(at: string | number): string {
  return clock(at, CLOCK_END);
}
