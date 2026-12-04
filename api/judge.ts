/// <reference types="node" />
// POST /api/judge  { text }  →  the decision model's raw answers for that sentence.
//
// Runs on Vercel (Node.js runtime, Web handler: `export default { fetch }`). The browser never
// talks to the model provider: the questions come from src/config.ts (JUDGE) and the
// credentials from the environment, both only here. Signals are worked out in the browser (src/judge/signals.ts)
// so ?debug can show the raw answers.
import { JUDGE } from '../src/config.js';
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
  fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') {
      return Promise.resolve(fail('bad_request', 'POST만 받아요.', 405));
    }
    return judge(request);
  },
};

async function judge(request: Request): Promise<Response> {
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
  const message = text.trim();
  if (message.length < JUDGE.minChars) return fail('bad_request', `${JUDGE.minChars}자 이상이어야 해요.`, 400);
  if (message.length > JUDGE.maxChars) return fail('bad_request', `${JUDGE.maxChars}자까지만 받아요.`, 400);

  const input = { state: { situation: JUDGE.situation, message }, questions: JUDGE.questions };
  const started = Date.now();
  let retries = 0;
  for (;;) {
    try {
      const out = await runDecision(JUDGE.model, input, request.signal);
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
