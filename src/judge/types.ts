// Shapes shared by the browser and api/judge.ts (type-only, no runtime code).

/** One answer per question, as the decision model returns it. */
export type JudgeAnswer =
  | { type: 'noul'; noul: number }
  | { type: 'choice'; choice: string; confidence: number; probabilities: Record<string, number> }
  | {
      type: 'score';
      score: number;
      confidence: number;
      legend?: Record<string, string>;
      probabilities: Record<string, number>;
    };

export interface JudgeUsage {
  input_tokens?: number;
  output_tokens?: number;
}

/** POST /api/judge → 200. */
export interface JudgeOk {
  ok: true;
  /** Model that answered (as reported by the provider). */
  model: string;
  answers: Record<string, JudgeAnswer>;
  usage: JudgeUsage;
  /** Time spent calling the model on the server, retries included (ms). */
  upstreamMs: number;
  /** 429 retries the server made before this answer. */
  retries: number;
}

export type JudgeErrorKind =
  | 'quota' // daily free allowance used up — do not retry today
  | 'rate_limited' // 429 still after the retries
  | 'auth' // token missing permission / wrong account
  | 'config' // environment variables missing on the server
  | 'bad_request' // empty / too long / not JSON
  | 'upstream' // anything else from the provider
  | 'network' // browser could not reach /api/judge
  | 'timeout';

/** POST /api/judge → 4xx/5xx (and client-side failures). */
export interface JudgeFail {
  ok: false;
  error: JudgeErrorKind;
  message: string;
  retries: number;
  status?: number;
}

export type JudgeResult = JudgeOk | JudgeFail;
