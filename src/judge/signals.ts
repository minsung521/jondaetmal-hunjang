// Decision-model answers → ExpressionDirector signals. The face itself is chosen by
// SIGNAL_RULES; this only turns probabilities into the signal values those rules read.
//   politeness  = probability-weighted level of the 5-step score (0..4)
//   confidence  = the politeness answer's confidence (not asked separately)
//   banmal, wrongHonorific, apjonbeop, flattery, frivolous = P(yes) of each noul question
import type { SignalName } from '../config';
import type { JudgeAnswer } from './types';

export const NOUL_SIGNALS = ['banmal', 'wrongHonorific', 'apjonbeop', 'flattery', 'frivolous'] as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Weighted mean of a score answer's level probabilities (falls back to its `score`). */
export function weightedLevel(a: Extract<JudgeAnswer, { type: 'score' }>): number {
  let sum = 0;
  let total = 0;
  for (const [level, p] of Object.entries(a.probabilities ?? {})) {
    const k = Number(level);
    if (Number.isFinite(k) && Number.isFinite(p)) {
      sum += k * p;
      total += p;
    }
  }
  return total > 0 ? sum / total : a.score;
}

export function answersToSignals(answers: Record<string, JudgeAnswer>): Partial<Record<SignalName, number>> {
  const out: Partial<Record<SignalName, number>> = {};
  const p = answers.politeness;
  if (p?.type === 'score') {
    out.politeness = Math.min(4, Math.max(0, weightedLevel(p)));
    out.confidence = clamp01(p.confidence);
  }
  for (const name of NOUL_SIGNALS) {
    const a = answers[name];
    if (a?.type === 'noul') out[name] = clamp01(a.noul);
  }
  return out;
}
