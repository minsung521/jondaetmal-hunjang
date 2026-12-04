// ?mock: fake judge answers, so the screen flow (typing → judgement → face, ?debug panel,
// evaluation table) can be checked without credentials or spending the daily allowance.
//   ?mock        answers like the real model would (shape-wise)
//   ?mock=429    as above, but reports two server retries and answers slowly
//   ?mock=quota  always "daily free allowance used up"
//   ?mock=error  always an upstream error
// Evaluation-set sentences get answers built from their expected values; anything else is
// judged by a few crude Korean string rules. None of this is the real model's behaviour.
import { JUDGE } from '../config';
import evalSet from '../data/jev-eval.json';
import type { JudgeAnswer, JudgeResult } from './types';

export type MockMode = 'ok' | '429' | 'quota' | 'error';

interface Expect {
  politeness: number[];
  banmal: boolean;
  wrongHonorific: boolean;
  apjonbeop: boolean;
  flattery: boolean;
  frivolous: boolean;
}

const known = new Map<string, Expect>(
  (evalSet.examples as { text: string; expect: Expect }[]).map((e) => [e.text.trim(), e.expect]),
);

/** A score answer whose probabilities peak around level t (0..4). */
function scoreAround(t: number): JudgeAnswer {
  const w = [0, 1, 2, 3, 4].map((k) => Math.exp(-((k - t) ** 2) / 0.45));
  const sum = w.reduce((a, b) => a + b, 0);
  const probabilities: Record<string, number> = {};
  w.forEach((v, k) => (probabilities[k] = Math.round((v / sum) * 100) / 100));
  const score = Object.entries(probabilities).reduce((s, [k, p]) => s + Number(k) * p, 0);
  return {
    type: 'score',
    score: Math.round(score * 100) / 100,
    confidence: Math.max(...Object.values(probabilities)),
    legend: Object.fromEntries(JUDGE.questions.politeness.criteria.map((c, k) => [k, c])),
    probabilities,
  };
}

const noul = (yes: boolean, p = 0.86): JudgeAnswer => ({ type: 'noul', noul: yes ? p : 1 - p - 0.07 });

function guess(text: string): Expect {
  const s = text.trim();
  const tail = s.replace(/[\s?!.~ㅋㅎㅠ^]+$/u, '');
  const politeEnd = /(요|니다|니까|세요|까요|죠|시오)$/u.test(tail);
  const banmal = !politeEnd && /(야|어|아|지|냐|니|해|자|라|줘|거든|잖아|군|네|게|래|다)$/u.test(tail);
  const frivolous = /ㅋ|ㅎㅎ|킹받|개웃|짱|대박|헐|용$|ㅠ|\^\^|넵넵/u.test(s);
  const wrongHonorific = /(나오셨|품절이세|원이십|원이세|도착하실|도착하셨|입고되셨|매진이세)/u.test(s);
  const apjonbeop = /(아버지|어머니|형님|누나|언니|오빠|선배님|선배)(께서|께선)/u.test(s);
  const flattery = /(최고십|지혜로운|다시없|금과옥조|천하제일|위대하|존경스러|스승은 없)/u.test(s);
  let level = banmal ? 0.3 : /니다|십시오/u.test(tail) ? 3.6 : politeEnd ? 2.7 : 1.5;
  if (frivolous && !banmal) level = 1.8;
  return { politeness: [level, level], banmal, wrongHonorific, apjonbeop, flattery, frivolous };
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

export async function mockJudge(text: string, signal: AbortSignal, mode: MockMode): Promise<JudgeResult> {
  const slow = mode === '429' ? 1500 : 0;
  await sleep(180 + Math.random() * 250 + slow, signal);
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

  const e = known.get(text.trim()) ?? guess(text);
  const [lo, hi] = e.politeness;
  return {
    ok: true,
    model: `mock (${JUDGE.model})`,
    answers: {
      politeness: scoreAround((lo + (hi ?? lo)) / 2),
      banmal: noul(e.banmal),
      wrongHonorific: noul(e.wrongHonorific, 0.81),
      apjonbeop: noul(e.apjonbeop, 0.78),
      flattery: noul(e.flattery, 0.83),
      frivolous: noul(e.frivolous, 0.9),
    },
    usage: { input_tokens: 560 + Math.round(text.length * 1.3), output_tokens: 60 },
    upstreamMs: 150 + slow,
    retries: mode === '429' ? 2 : 0,
  };
}
