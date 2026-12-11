// ?mock: fake judge answers, so the screen flow (typing → judgement → face, ?debug panel,
// evaluation table, ?demo) can be checked without credentials or spending the daily allowance.
//   ?mock        answers like the real model would (shape-wise)
//   ?mock=429    as above, but reports two server retries and answers slowly
//   ?mock=quota  always "daily free allowance used up"
//   ?mock=error  always an upstream error
// Demo sentences get their keyframes (src/judge/demo.ts), evaluation-set sentences answers
// built from their expected values, anything else a few crude Korean string rules. None of
// this is the real model's behaviour.
import { EMOTIONS, JUDGE, type Emotion } from '../config';
import evalSet from '../data/jev-eval.json';
import { demoKeyframe } from './demo';
import type { JudgeAnswer, JudgeResult } from './types';

export type MockMode = 'ok' | '429' | 'quota' | 'error';

interface Guess {
  emotion: Partial<Record<Emotion, number>>;
  intensity: number;
  politeness: number;
  banmal: number;
  wrongHonorific: number;
  apjonbeop: number;
  spelling: number;
}

interface Expect {
  politeness: number[];
  banmal: boolean;
  wrongHonorific: boolean;
  apjonbeop: boolean;
  spelling?: boolean;
  emotion: Emotion[];
}

const known = new Map<string, Expect>(
  (evalSet.examples as { text: string; expect: Expect }[]).map((e) => [e.text.trim(), e.expect]),
);

/** A score answer whose probabilities peak around level t (0..4). */
function scoreAround(t: number, criteria: string[]): JudgeAnswer {
  const w = criteria.map((_, k) => Math.exp(-((k - t) ** 2) / 0.45));
  const sum = w.reduce((a, b) => a + b, 0);
  const probabilities: Record<string, number> = {};
  w.forEach((v, k) => (probabilities[k] = Math.round((v / sum) * 100) / 100));
  const score = Object.entries(probabilities).reduce((s, [k, p]) => s + Number(k) * p, 0);
  return {
    type: 'score',
    score: Math.round(score * 100) / 100,
    confidence: Math.max(...Object.values(probabilities)),
    legend: Object.fromEntries(criteria.map((c, k) => [k, c])),
    probabilities,
  };
}

function choice(dist: Partial<Record<Emotion, number>>): JudgeAnswer {
  const raw = EMOTIONS.map((e) => Math.max(dist[e] ?? 0, 0.005));
  const sum = raw.reduce((a, b) => a + b, 0);
  const probabilities = Object.fromEntries(EMOTIONS.map((e, i) => [e, Math.round((raw[i] / sum) * 1000) / 1000]));
  const best = EMOTIONS.reduce((a, b) => (probabilities[b] > probabilities[a] ? b : a));
  return { type: 'choice', choice: best, confidence: probabilities[best], probabilities };
}

const noul = (p: number): JudgeAnswer => ({ type: 'noul', noul: Math.round(p * 100) / 100 });

function fromExpect(e: Expect): Guess {
  const share = [0.55, 0.25, 0.1];
  const emotion: Partial<Record<Emotion, number>> = {};
  e.emotion.forEach((name, i) => (emotion[name] = share[i] ?? 0.05));
  const [lo, hi] = e.politeness;
  return {
    emotion,
    intensity: e.emotion[0] === 'neutral' ? 1 : 2.5,
    politeness: (lo + (hi ?? lo)) / 2,
    banmal: e.banmal ? 0.86 : 0.07,
    wrongHonorific: e.wrongHonorific ? 0.81 : 0.12,
    apjonbeop: e.apjonbeop ? 0.78 : 0.15,
    spelling: e.spelling ? 0.85 : 0.06,
  };
}

function guess(text: string): Guess {
  const s = text.trim();
  const tail = s.replace(/[\s?!.~ㅋㅎㅠ^]+$/u, '');
  const politeEnd = /(요|니다|니까|세요|까요|죠|시오)$/u.test(tail);
  const banmal = !politeEnd && /(야|어|아|지|냐|니|해|자|라|줘|거든|잖아|군|네|게|래|다)$/u.test(tail);
  const frivolous = /ㅋ|ㅎㅎ|킹받|개웃|짱|대박|헐|용$|ㅠ|\^\^|넵넵/u.test(s);
  const wrongHonorific = /(나오셨|품절이세|원이십|원이세|도착하실|도착하셨|입고되셨|매진이세)/u.test(s);
  const apjonbeop = /(아버지|어머니|형님|누나|언니|오빠|선배님|선배)(께서|께선)/u.test(s);
  const flattery = /(최고십|지혜로운|다시없|금과옥조|천하제일|위대하|존경스러|스승은 없)/u.test(s);
  let emotion: Partial<Record<Emotion, number>> = { neutral: 0.7, happy: 0.15, surprised: 0.15 };
  let intensity = 1;
  const spelling = /(낳았|무뇌한|곱셈추위|어의없|금새|됬|몇일|않되|오랫만|희안|설겆이)/u.test(s);
  if (spelling) (emotion = { surprised: 0.75, happy: 0.15, neutral: 0.1 }), (intensity = 3);
  else if (/(서운|섭섭|슬프|외로|안 볼|헤어|떠나)/u.test(s)) (emotion = { sad: 0.6, neutral: 0.25, angry: 0.15 }), (intensity = 2.5);
  else if (/(헉|깜짝|정말요\?|진짜요\?|세상에|무서|큰일)/u.test(s)) (emotion = { surprised: 0.6, neutral: 0.25, happy: 0.15 }), (intensity = 2.5);
  else if (banmal) (emotion = { angry: 0.7, neutral: 0.2, surprised: 0.1 }), (intensity = 2.5);
  else if (frivolous) (emotion = { angry: 0.5, surprised: 0.3, neutral: 0.2 }), (intensity = 2);
  else if (flattery) (emotion = { happy: 0.55, neutral: 0.45 }), (intensity = 2);
  else if (wrongHonorific) (emotion = { surprised: 0.45, neutral: 0.55 }), (intensity = 1.5);
  else if (apjonbeop) (emotion = { neutral: 0.55, happy: 0.45 }), (intensity = 1.5);
  else if (politeEnd) (emotion = { happy: 0.6, neutral: 0.4 }), (intensity = 2);
  let politeness = banmal ? 0.3 : /니다|십시오/u.test(tail) ? 3.6 : politeEnd ? 2.7 : 1.5;
  if (frivolous && !banmal) politeness = 1.8;
  return {
    emotion,
    intensity,
    politeness,
    banmal: banmal ? 0.86 : 0.07,
    wrongHonorific: wrongHonorific ? 0.81 : 0.12,
    apjonbeop: apjonbeop ? 0.78 : 0.15,
    spelling: spelling ? 0.85 : 0.06,
  };
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      reject(signal.reason ?? new DOMException('aborted', 'AbortError'));
    });
  });
}

/** Fixed fake latency in ms (?mock&lat=<ms>, for timing rehearsals); null = 180–430 ms. */
let fixedLatency: number | null = null;
export function setMockLatency(ms: number | null): void {
  fixedLatency = ms;
}

export async function mockJudge(text: string, signal: AbortSignal, mode: MockMode): Promise<JudgeResult> {
  const slow = mode === '429' ? 1500 : 0;
  await sleep((fixedLatency ?? 180 + Math.random() * 250) + slow, signal);
  if (mode === 'quota') {
    return {
      ok: false,
      error: 'quota',
      message: '3036 You have used up your daily free allocation of 10,000 neurons. (mock)',
      retries: 0,
      status: 429,
    };
  }
  if (mode === 'error') return { ok: false, error: 'upstream', message: 'mock upstream error', retries: 0, status: 502 };

  const t = text.trim();
  const k = demoKeyframe(t);
  const e = known.get(t);
  const g: Guess = k
    ? { ...k, apjonbeop: k.apjonbeop ?? 0.05, wrongHonorific: k.wrongHonorific ?? 0.05, spelling: k.spelling ?? 0.04 }
    : e
      ? fromExpect(e)
      : guess(t);
  return {
    ok: true,
    model: `mock (${JUDGE.model})`,
    answers: {
      politeness: scoreAround(g.politeness, JUDGE.questions.politeness.criteria),
      banmal: noul(g.banmal),
      wrongHonorific: noul(g.wrongHonorific),
      apjonbeop: noul(g.apjonbeop),
      spelling: noul(g.spelling),
      emotion: choice(g.emotion),
      intensity: scoreAround(g.intensity, JUDGE.questions.intensity.criteria),
    },
    usage: { input_tokens: 1360 + Math.round(text.length * 0.4), output_tokens: 0 },
    upstreamMs: 150 + slow,
    retries: mode === '429' ? 2 : 0,
  };
}
