// Decision-model answers → ExpressionDirector signals. The face is then made by the director:
// emotion layer (EMOTION_POSES blended by the emotion probabilities and intensity) plus the
// lecture events (SIGNAL_RULES).
//   neutral … surprised = the emotion choice's probability per option (0..1)
//   intensity          = probability-weighted level of the 5-step intensity score (0..4)
//   politeness         = probability-weighted level of the 5-step politeness score (0..4)
//   banmal, wrongHonorific, apjonbeop, spelling = P(yes) of each noul question
//   (main.ts then applies SignalGate and pullTowardSurprise)
import { EMOTIONS, SENTENCE_GATE, SPELLING_SURPRISE, type Emotion, type SignalName } from '../config';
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

/**
 * A sure typo pulls the emotions toward surprised (config SPELLING_SURPRISE). Applied after the
 * SignalGate, so a misspelt-looking fragment mid-word does not count.
 */
export function pullTowardSurprise(signals: Partial<Record<SignalName, number>>): Partial<Record<SignalName, number>> {
  const { from, weight } = SPELLING_SURPRISE;
  const m = clamp((weight * ((signals.spelling ?? 0) - from)) / (1 - from), 0, 1);
  if (m <= 0 || signals.surprised === undefined) return signals;
  const out = { ...signals };
  for (const e of EMOTIONS) out[e] = (1 - m) * (out[e] ?? 0) + (e === 'surprised' ? m : 0);
  return out;
}

/** Whether a judged text ends a sentence (config SENTENCE_GATE.ends). */
export function endsSentence(text: string): boolean {
  const t = text.trimEnd();
  return t.length > 0 && SENTENCE_GATE.ends.includes(t.slice(-1));
}

/**
 * Holds SENTENCE_GATE.signals down on mid-sentence judgements: each may rise only when
 * `atEnd` (a finished sentence, or typing stopped) and may fall any time. An emotion held down
 * hands its freed probability to the other emotions in proportion.
 */
export class SignalGate {
  private last: Partial<Record<SignalName, number>> = {};

  apply(signals: Partial<Record<SignalName, number>>, atEnd: boolean): Partial<Record<SignalName, number>> {
    const out = { ...signals };
    if (!atEnd) {
      for (const name of SENTENCE_GATE.signals) {
        const v = out[name];
        if (v === undefined) continue;
        const held = Math.min(v, this.last[name] ?? 0);
        if (held === v) continue;
        out[name] = held;
        if ((EMOTIONS as readonly string[]).includes(name)) {
          const others = EMOTIONS.filter((e): e is Emotion => e !== name);
          const rest = others.reduce((sum, e) => sum + (out[e] ?? 0), 0);
          for (const e of others) {
            out[e] = rest > 0 ? (out[e] ?? 0) + ((v - held) * (out[e] ?? 0)) / rest : e === 'neutral' ? v - held : (out[e] ?? 0);
          }
        }
      }
    }
    for (const name of SENTENCE_GATE.signals) if (out[name] !== undefined) this.last[name] = out[name];
    return out;
  }

  reset(): void {
    this.last = {};
  }
}
