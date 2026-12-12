// Evaluation set (src/data/jev-eval.json) → per-signal accuracy.
//   emotion: right when the top emotion is one of the example's accepted emotions
//   politeness: right when the weighted level falls inside the example's [min, max]
//   noul signals: right when (P(yes) ≥ 0.5) matches the expected yes/no
import { JUDGE, type Emotion, type SignalName } from '../config';
import evalSet from '../data/jev-eval.json';
import { NOUL_SIGNALS, answersToSignals, topEmotion } from './signals';
import type { JudgeClient } from './JudgeClient';
import type { JudgeResult } from './types';

export type NoulSignal = (typeof NOUL_SIGNALS)[number];

export interface EvalExample {
  id: string;
  group: string;
  text: string;
  expect: { politeness: number[]; emotion: Emotion[] } & Record<NoulSignal, boolean>;
}

export type EvalSignal = 'emotion' | 'politeness' | NoulSignal;

export const EVAL_EXAMPLES = evalSet.examples as EvalExample[];

export interface EvalRow {
  example: EvalExample;
  result: JudgeResult;
  rttMs: number;
  signals: Partial<Record<SignalName, number>>;
  /** Top emotion of the answer. */
  top: Emotion | null;
  /** Signal → right? (missing = request failed) */
  correct: Partial<Record<EvalSignal, boolean>>;
}

export interface EvalSummary {
  signal: EvalSignal;
  right: number;
  total: number;
  /** Positives caught / positives (noul only). */
  positivesCaught?: number;
  positives?: number;
  misses: string[];
}

const sleep = (ms: number, stop?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    stop?.addEventListener('abort', () => (clearTimeout(t), resolve()));
  });

export function judgeRow(example: EvalExample, result: JudgeResult, rttMs: number): EvalRow {
  const signals = result.ok ? answersToSignals(result.answers) : {};
  const correct: EvalRow['correct'] = {};
  const top = result.ok ? topEmotion(result.answers) : null;
  if (result.ok) {
    if (top) correct.emotion = example.expect.emotion.includes(top);
    const [lo, hi] = example.expect.politeness;
    const p = signals.politeness;
    if (p !== undefined) correct.politeness = p >= lo - 1e-9 && p <= hi + 1e-9;
    for (const name of NOUL_SIGNALS) {
      const v = signals[name];
      if (v !== undefined) correct[name] = v >= 0.5 === example.expect[name];
    }
  }
  return { example, result, rttMs, signals, top, correct };
}

/** Runs the set one sentence at a time; stops early on the daily-allowance error or `stop`. */
export async function runEval(
  client: JudgeClient,
  onRow: (row: EvalRow, index: number, total: number) => void,
  stop?: AbortSignal,
): Promise<EvalRow[]> {
  const rows: EvalRow[] = [];
  for (const [i, example] of EVAL_EXAMPLES.entries()) {
    if (stop?.aborted) break;
    const { result, rttMs } = await client.judgeOnce(example.text, stop);
    if (stop?.aborted) break;
    const row = judgeRow(example, result, rttMs);
    rows.push(row);
    onRow(row, i, EVAL_EXAMPLES.length);
    if (!result.ok && result.error === 'quota') break;
    await sleep(JUDGE.evalPauseMs, stop);
  }
  return rows;
}

export function summarize(rows: EvalRow[]): EvalSummary[] {
  return (['emotion', 'politeness', ...NOUL_SIGNALS] as const).map((signal) => {
    const s: EvalSummary = { signal, right: 0, total: rows.length, misses: [] };
    if (signal !== 'politeness' && signal !== 'emotion') {
      s.positives = 0;
      s.positivesCaught = 0;
    }
    for (const r of rows) {
      const ok = r.correct[signal] === true;
      if (ok) s.right++;
      else s.misses.push(r.example.id);
      if (signal !== 'politeness' && signal !== 'emotion' && r.example.expect[signal]) {
        s.positives!++;
        if (ok) s.positivesCaught!++;
      }
    }
    return s;
  });
}
