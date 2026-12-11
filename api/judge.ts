/// <reference types="node" />
// POST /api/judge  { text }  →  the decision model's raw answers for that sentence.
//
// Runs on Vercel (Node.js runtime, Web handler: `export default { fetch }`). The browser never
// talks to the model provider: the questions come from src/config.ts (JUDGE) and the
// credentials from the environment, both only here. Signals are worked out in the browser (src/judge/signals.ts)
// so ?debug can show the raw answers.
import { JUDGE, SCRIPTS, scriptPauses, scriptPrefix, type JudgeQuestion } from '../src/config.js';
import type { JudgeAnswer, JudgeFail, JudgeOk } from '../src/judge/types.js';
import { JUDGE_VARIANTS } from './_lib/variants.js';
import { DecisionError, runDecision } from './_lib/decisionModel.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function reply(body: JudgeOk | JudgeFail, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function fail(error: JudgeFail['error'], message: string, status: number, retries = 0): Response {
  return reply({ ok: false, error, message, retries, status }, status);
}

// Vercel Functions (Node.js runtime) Web handler: a default export with `fetch`.
export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'GET') return probe(request);
    if (request.method !== 'POST') return fail('bad_request', 'POST만 받아요.', 405);
    // Only this site's own page may spend the daily allowance.
    const origin = request.headers.get('origin');
    if (origin && new URL(origin).host !== new URL(request.url).host) {
      return fail('bad_request', '다른 사이트에서 온 요청이에요.', 403);
    }
    let text: unknown;
    try {
      text = ((await request.json()) as { text?: unknown }).text;
    } catch {
      return fail('bad_request', 'JSON 본문 { "text": "…" }이 필요해요.', 400);
    }
    if (typeof text !== 'string') return fail('bad_request', 'text는 문자열이어야 해요.', 400);
    return judge(text, request.signal);
  },
};

/**
 * GET /api/judge?probe=… (preview deployments only; 405 in production):
 *   <key>                 a JUDGE.probes sentence → the full answer (input-token count etc.)
 *   script:<id>:<n>       SCRIPTS[id] as shown at its n-th pause → the full answer
 *   points:<id>           every pause of SCRIPTS[id] → one short row each
 *   trace:<id>            every typed prefix of SCRIPTS[id] (one syllable at a time) → short rows
 *   say | points | trace  the same for `t=<text>` (pauses marked with |)
 *   eval                  the evaluation set (src/data/jev-eval.json) → short rows + expectations
 *   &v=<key>              ask a candidate rewording from api/_lib/variants.ts instead
 */
function probe(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const key = params.get('probe') ?? '';
  const v = params.get('v');
  if (process.env.VERCEL_ENV === 'production') return Promise.resolve(fail('bad_request', 'POST만 받아요.', 405));
  const questions = v && Object.hasOwn(JUDGE_VARIANTS, v) ? { ...JUDGE.questions, ...JUDGE_VARIANTS[v] } : JUDGE.questions;

  if (key === 'eval') return evalRows(questions, request.signal);
  const own = /^(points|trace):([0-9A-Za-z]+)$/.exec(key);
  const free = /^(say|points|trace)$/.exec(key);
  if (own || free) {
    const script = own ? (Object.hasOwn(SCRIPTS, own[2]) ? SCRIPTS[own[2]] : '') : (params.get('t') ?? '');
    const mode = (own ?? free)![1];
    if (!script || script.length > JUDGE.maxChars) return Promise.resolve(fail('bad_request', 'script/t가 필요해요.', 400));
    return shortRows(mode === 'say' ? [script.trim()] : mode === 'points' ? pauseTexts(script) : typedTexts(script), questions, request.signal);
  }

  let text: string | undefined = Object.hasOwn(JUDGE.probes, key) ? JUDGE.probes[key] : undefined;
  const m = /^script:([0-9A-Za-z]+):(\d+)$/.exec(key);
  if (m && Object.hasOwn(SCRIPTS, m[1])) {
    const n = Number(m[2]);
    if (n >= 1 && n <= scriptPauses(SCRIPTS[m[1]])) text = scriptPrefix(SCRIPTS[m[1]], n);
  }
  if (!text) return Promise.resolve(fail('bad_request', 'POST만 받아요.', 405));
  return judge(text, request.signal, questions);
}

/** The evaluation set, loaded only here so a problem with it cannot break the judge itself. */
async function evalRows(questions: Record<string, JudgeQuestion>, signal: AbortSignal): Promise<Response> {
  try {
    const mod = await import('../src/data/jev-eval.json', { with: { type: 'json' } });
    const examples = mod.default.examples as { id: string; text: string; expect: Record<string, unknown> }[];
    return await shortRows(
      examples.map((e) => e.text),
      questions,
      signal,
      examples.map((e) => ({ id: e.id, expect: e.expect })),
    );
  } catch (err) {
    return fail('config', `평가 세트를 못 읽었어요: ${String(err)}`, 500);
  }
}

/** The text at each | pause of a script. */
function pauseTexts(script: string): string[] {
  const n = Math.max(1, scriptPauses(script));
  return Array.from({ length: n }, (_, i) => scriptPrefix(script, i + 1).trim());
}

/** Every distinct prefix of a script as it appears while typed one syllable at a time. */
function typedTexts(script: string): string[] {
  const texts: string[] = [];
  let typed = '';
  for (const ch of Array.from(script)) {
    if (ch === '|') continue;
    typed += ch;
    const t = typed.trim();
    if (t.length >= JUDGE.minChars && t !== texts[texts.length - 1]) texts.push(t);
  }
  return texts;
}

/** Judges each text (4 at a time) and returns one short row per text. */
async function shortRows(
  texts: string[],
  questions: Record<string, JudgeQuestion>,
  signal: AbortSignal,
  extra?: Record<string, unknown>[],
): Promise<Response> {
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const noul = (a: JudgeAnswer | undefined) => (a && a.type === 'noul' ? r2(a.noul) : null);
  const rows: unknown[] = new Array(texts.length);
  let next = 0;
  const worker = async () => {
    while (next < texts.length) {
      const i = next++;
      const started = Date.now();
      try {
        const out = await runDecision(
          JUDGE.model,
          { state: { situation: JUDGE.situation, message: texts[i] }, questions },
          signal,
        );
        const emo = out.answers.emotion;
        const probs: Record<string, number> = emo && emo.type === 'choice' ? (emo.probabilities ?? {}) : {};
        const top = Object.entries(probs).sort((a, b) => b[1] - a[1])[0] ?? ['?', 0];
        rows[i] = {
          ...extra?.[i],
          text: texts[i],
          top: top[0],
          p: r2(top[1]),
          ban: noul(out.answers.banmal),
          spell: noul(out.answers.spelling),
          happy: r2(probs.happy ?? 0),
          angry: r2(probs.angry ?? 0),
          surp: r2(probs.surprised ?? 0),
          ...(extra ? { wh: noul(out.answers.wrongHonorific), ap: noul(out.answers.apjonbeop) } : {}),
          ms: Date.now() - started,
        };
      } catch (err) {
        rows[i] = { text: texts[i], error: String(err) };
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return new Response(JSON.stringify({ ok: true, rows }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function judge(
  text: string,
  signal: AbortSignal,
  questions: Record<string, JudgeQuestion> = JUDGE.questions,
): Promise<Response> {
  const message = text.trim();
  if (message.length < JUDGE.minChars) return fail('bad_request', `${JUDGE.minChars}자 이상이어야 해요.`, 400);
  if (message.length > JUDGE.maxChars) return fail('bad_request', `${JUDGE.maxChars}자까지만 받아요.`, 400);

  const input = { state: { situation: JUDGE.situation, message }, questions };
  const started = Date.now();
  let retries = 0;
  for (;;) {
    try {
      const out = await runDecision(JUDGE.model, input, signal);
      return reply({ ok: true, ...out, upstreamMs: Date.now() - started, retries });
    } catch (err) {
      if (!(err instanceof DecisionError)) return fail('upstream', String(err), 500, retries);
      // A rate-limit 429 is worth a short wait; the daily allowance is not (it resets at 00:00 UTC).
      if (err.kind === 'rate_limited' && retries < JUDGE.retryDelaysMs.length) {
        await sleep(JUDGE.retryDelaysMs[retries]);
        retries++;
        continue;
      }
      switch (err.kind) {
        case 'quota':
          return fail('quota', err.message, 429, retries);
        case 'rate_limited':
          return fail('rate_limited', err.message, 429, retries);
        case 'auth':
          return fail('auth', err.message, 502, retries);
        case 'config':
          return fail('config', err.message, 500, retries);
        case 'aborted':
          return fail('network', err.message, 499, retries);
        default:
          return fail('upstream', err.message, 502, retries);
      }
    }
  }
}
