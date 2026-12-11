/// <reference types="node" />
// POST /api/judge  { text }  →  the decision model's raw answers for that sentence.
//
// Runs on Vercel (Node.js runtime, Web handler: `export default { fetch }`). The browser never
// talks to the model provider: the questions come from src/config.ts (JUDGE) and the
// credentials from the environment, both only here. Signals are worked out in the browser (src/judge/signals.ts)
// so ?debug can show the raw answers.
import { JUDGE, SCRIPTS, scriptPauses, scriptPrefix } from '../src/config.js';
import type { JudgeFail, JudgeOk } from '../src/judge/types.js';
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
 * GET /api/judge?probe=<key>: judges one fixed sentence with the real model (to check scripts
 * and measure input tokens without the page). Preview deployments only, fixed text only:
 *   <key> = a JUDGE.probes key, or script:<id>:<n> = SCRIPTS[id] as shown at its n-th pause.
 */
function probe(request: Request): Promise<Response> {
  const key = new URL(request.url).searchParams.get('probe') ?? '';
  const trace = /^trace:([0-9A-Za-z]+)$/.exec(key);
  if (trace && Object.hasOwn(SCRIPTS, trace[1]) && process.env.VERCEL_ENV !== 'production') {
    return traceScript(SCRIPTS[trace[1]], request.signal);
  }
  let text: string | undefined = Object.hasOwn(JUDGE.probes, key) ? JUDGE.probes[key] : undefined;
  const m = /^script:([0-9A-Za-z]+):(\d+)$/.exec(key);
  if (m && Object.hasOwn(SCRIPTS, m[1])) {
    const n = Number(m[2]);
    if (n >= 1 && n <= scriptPauses(SCRIPTS[m[1]])) text = scriptPrefix(SCRIPTS[m[1]], n);
  }
  if (process.env.VERCEL_ENV === 'production' || !text) {
    return Promise.resolve(fail('bad_request', 'POST만 받아요.', 405));
  }
  return judge(text, request.signal);
}

/**
 * GET /api/judge?probe=trace:<id> (preview only): judges every prefix of SCRIPTS[id] as it
 * appears while being typed (one syllable at a time) and returns one short row per prefix, so a
 * script can be checked for fragments that look rude before the sentence is finished.
 */
async function traceScript(script: string, signal: AbortSignal): Promise<Response> {
  const chars = Array.from(script);
  const texts: string[] = [];
  let typed = '';
  for (const ch of chars) {
    if (ch === '|') continue;
    typed += ch;
    const t = typed.trim();
    if (t.length >= JUDGE.minChars && t !== texts[texts.length - 1]) texts.push(t);
  }
  const noul = (a: JudgeOk['answers'][string] | undefined) =>
    a && a.type === 'noul' ? Math.round(a.noul * 100) / 100 : null;
  const rows: unknown[] = new Array(texts.length);
  let next = 0;
  const worker = async () => {
    while (next < texts.length) {
      const i = next++;
      const started = Date.now();
      try {
        const out = await runDecision(
          JUDGE.model,
          { state: { situation: JUDGE.situation, message: texts[i] }, questions: JUDGE.questions },
          signal,
        );
        const emo = out.answers.emotion;
        const probs = emo && emo.type === 'choice' ? emo.probabilities : {};
        const top = Object.entries(probs).sort((a, b) => b[1] - a[1])[0] ?? ['?', 0];
        rows[i] = {
          text: texts[i],
          top: top[0],
          p: Math.round(top[1] * 100) / 100,
          ban: noul(out.answers.banmal),
          spell: noul(out.answers.spelling),
          happy: Math.round((probs.happy ?? 0) * 100) / 100,
          angry: Math.round((probs.angry ?? 0) * 100) / 100,
          surp: Math.round((probs.surprised ?? 0) * 100) / 100,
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

async function judge(text: string, signal: AbortSignal): Promise<Response> {
  const message = text.trim();
  if (message.length < JUDGE.minChars) return fail('bad_request', `${JUDGE.minChars}자 이상이어야 해요.`, 400);
  if (message.length > JUDGE.maxChars) return fail('bad_request', `${JUDGE.maxChars}자까지만 받아요.`, 400);

  const input = { state: { situation: JUDGE.situation, message }, questions: JUDGE.questions };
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
