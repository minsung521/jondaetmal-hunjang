// ?script gauge: what one judgement ("tick") shows (config GAUGE.tick). No DOM, so the tick log
// can be replayed in Node.
//
// Every judge answer is a tick: the numbers change only then and stay put in between. With &mock
// the keyframe values get a small wobble each tick, as a real model's answers do — a sure value
// (high probability) wobbles less than an unsure one. The four shown emotions and the hidden
// neutral always add up to 100 %.
import { GAUGE, type SignalName } from '../config';

type Signals = Partial<Record<SignalName, number>>;
export type ShownEmotion = 'happy' | 'sad' | 'angry' | 'surprised';
export const SHOWN: ShownEmotion[] = ['happy', 'sad', 'angry', 'surprised'];

export interface GaugeReading {
  /** Percent to one decimal (e.g. 47.3); with the hidden neutral they add up to 100.0. */
  pct: Record<ShownEmotion | 'neutral', number>;
  /** 0–4, one decimal (null before any politeness answer). */
  politeness: number | null;
  /** Percent to one decimal (null when not judged). */
  banmal: number | null;
  spelling: number | null;
}

type Rng = () => number;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Wobble (%p) for a probability p (0–1): GAUGE.tick.jitterPp.unsure at 0 → .sure at 1, and never more than ~60 % of a small value. */
export function jitterAmp(p: number): number {
  const { sure, unsure } = GAUGE.tick.jitterPp;
  return Math.min(unsure + (sure - unsure) * clamp(p, 0, 1), 0.4 + 0.6 * clamp(p, 0, 1) * 100);
}

const wobble = (p: number, jitter: boolean, rng: Rng) => {
  const amp = jitter ? jitterAmp(p) : 0;
  return clamp(p * 100 + (rng() * 2 - 1) * amp, 0, 100);
};

/** The numbers one tick shows for these (gated) signals; jitter = &mock wobble. */
export function gaugeReading(signals: Signals, jitter: boolean, rng: Rng = Math.random): GaugeReading {
  // Worked in tenths of a percent (integers), so the sum is exact.
  const t = { happy: 0, sad: 0, angry: 0, surprised: 0, neutral: 0 };
  for (const e of SHOWN) t[e] = Math.round(wobble(signals[e] ?? 0, jitter, rng) * 10);
  // Rounding / wobble must not push the shown four past 100 %: take the excess off the largest.
  let excess = SHOWN.reduce((s, e) => s + t[e], 0) - 1000;
  while (excess > 0) {
    const top = SHOWN.reduce((a, b) => (t[b] > t[a] ? b : a));
    const cut = Math.min(excess, t[top]);
    t[top] -= cut;
    excess -= cut;
  }
  t.neutral = 1000 - SHOWN.reduce((s, e) => s + t[e], 0);
  const pct = { happy: t.happy / 10, sad: t.sad / 10, angry: t.angry / 10, surprised: t.surprised / 10, neutral: t.neutral / 10 };

  let politeness: number | null = null;
  if (signals.politeness !== undefined) {
    const j = jitter ? (rng() * 2 - 1) * GAUGE.tick.jitterPolite : 0;
    politeness = Math.round(clamp(signals.politeness + j, 0, 4) * 10) / 10;
  }
  const prob = (v: number | undefined) => (v === undefined ? null : Math.round(wobble(v, jitter, rng) * 10) / 10);
  return { pct, politeness, banmal: prob(signals.banmal), spelling: prob(signals.spelling) };
}

/** With &mock: a believable response time for the tick (ms, GAUGE.tick.fakeMs). */
export function fakeResponseMs(rng: Rng = Math.random): number {
  const [lo, hi] = GAUGE.tick.fakeMs;
  // Mostly in the lower half, now and then slower (like real round trips).
  return Math.round(lo + (hi - lo) * Math.pow(rng(), 1.6));
}
