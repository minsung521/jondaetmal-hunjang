/// <reference types="node" />
// Adapter: the ONLY place that knows how the decision model is called.
//
// Today: Cloudflare Workers AI REST (`accounts/{id}/ai/run`), credentials from the
// environment (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN). To move to another host later
// (e.g. Vercel AI Gateway with typesafe-ai/jev-1.14.0), rewrite this file and keep the
// exported `runDecision` / `DecisionError` contract; api/judge.ts and the browser stay as they are.
//
// Files under api/_lib are not deployed as their own functions (leading underscore).
import type { JudgeQuestion } from '../../src/config.js';
import type { JudgeAnswer, JudgeUsage } from '../../src/judge/types.js';

export interface DecisionInput {
  /** Text or structured data the questions are about. */
  state: unknown;
  questions: Record<string, JudgeQuestion>;
}

export interface DecisionOutput {
  model: string;
  answers: Record<string, JudgeAnswer>;
  usage: JudgeUsage;
}

export type DecisionErrorKind = 'quota' | 'rate_limited' | 'auth' | 'config' | 'upstream' | 'aborted';

export class DecisionError extends Error {
  constructor(
    readonly kind: DecisionErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Cloudflare's code for "used up your daily free allocation of 10,000 neurons". */
const DAILY_FREE_ALLOWANCE_USED = 3036;

interface CloudflareEnvelope {
  success?: boolean;
  result?: unknown;
  errors?: { code?: number; message?: string }[];
}

export async function runDecision(model: string, input: DecisionInput, signal?: AbortSignal): Promise<DecisionOutput> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) {
    throw new DecisionError('config', 'CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN 환경변수가 없어요.');
  }

  // Workers AI-hosted models (@cf/...) take the model in the path and the input flat
  // (with a short `model` selector, e.g. "clef-flash"); third-party models such as
  // typesafe/jev go to the universal endpoint as { model, input }.
  const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run`;
  const hosted = model.startsWith('@cf/');
  const url = hosted ? `${base}/${model}` : base;
  const body = hosted
    ? { model: model.split('/').pop(), state: input.state, questions: input.questions }
    : { model, input: { state: input.state, questions: input.questions } };

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw new DecisionError('aborted', '요청이 취소됐어요.');
    throw new DecisionError('upstream', `모델 서버에 연결하지 못했어요: ${String(err)}`);
  }

  const text = await res.text();
  let json: CloudflareEnvelope & Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON error page; handled below by status.
  }
  const errors = json.errors ?? [];
  const message = errors.map((e) => `${e.code ?? ''} ${e.message ?? ''}`.trim()).join('; ') || text.slice(0, 300);

  if (!res.ok || json.success === false) {
    const quota =
      errors.some((e) => e.code === DAILY_FREE_ALLOWANCE_USED) || /daily free allocation/i.test(message);
    if (quota) throw new DecisionError('quota', message, res.status);
    if (res.status === 429) throw new DecisionError('rate_limited', message, res.status);
    if (res.status === 401 || res.status === 403) throw new DecisionError('auth', message, res.status);
    throw new DecisionError('upstream', message || `HTTP ${res.status}`, res.status);
  }

  // REST answers come wrapped in { result } (Workers AI) or bare (some gateway routes).
  const out = (json.result ?? json) as Partial<DecisionOutput>;
  if (!out || typeof out !== 'object' || !out.answers) {
    throw new DecisionError('upstream', `answers가 없는 응답이에요: ${text.slice(0, 200)}`, res.status);
  }
  return { model: out.model ?? model, answers: out.answers, usage: out.usage ?? {} };
}
