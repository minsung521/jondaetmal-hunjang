// Decision-model answers → ExpressionDirector signals. The face is then made by the director:
// emotion layer (EMOTION_POSES blended by the emotion probabilities and intensity) plus the
// lecture events (SIGNAL_RULES).
//   neutral … surprised = the emotion choice's probability per option (0..1)
//   intensity          = probability-weighted level of the 5-step intensity score (0..4)
//   politeness         = probability-weighted level of the 5-step politeness score (0..4)
//   banmal, wrongHonorific, apjonbeop, spelling = P(yes) of each noul question
import { EMOTIONS, type SignalName } from '../config';
import type { JudgeAnswer } from './types';

export const NOUL_SIGNALS = ['banmal', 'wrongHonorific', 'apjonbeop', 'spelling'] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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
  const emotion = answers.emotion;
  if (emotion?.type === 'choice') {
    for (const e of EMOTIONS) out[e] = clamp(emotion.probabilities?.[e] ?? 0, 0, 1);
  }
  const intensity = answers.intensity;
  if (intensity?.type === 'score') out.intensity = clamp(weightedLevel(intensity), 0, 4);
  const politeness = answers.politeness;
  if (politeness?.type === 'score') out.politeness = clamp(weightedLevel(politeness), 0, 4);
  for (const name of NOUL_SIGNALS) {
    const a = answers[name];
    if (a?.type === 'noul') out[name] = clamp(a.noul, 0, 1);
  }
  return out;
}

/** The most probable emotion of an answer set (null if there is no emotion answer). */
export function topEmotion(answers: Record<string, JudgeAnswer>): (typeof EMOTIONS)[number] | null {
  const a = answers.emotion;
  if (a?.type !== 'choice') return null;
  let best: (typeof EMOTIONS)[number] | null = null;
  for (const e of EMOTIONS) if (best === null || (a.probabilities?.[e] ?? 0) > (a.probabilities?.[best] ?? 0)) best = e;
  return best;
}
