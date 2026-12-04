// Browser side of stage F: turns keystrokes into at most one judge request per pause.
//
//   • every edit: typing = true, restart a JUDGE.debounceMs timer
//   • timer fires: typing = false; under JUDGE.minChars → nothing sent (last signals stay)
//   • same sentence as before → cached answer, no request
//   • a new request aborts the previous one (AbortController); a late answer is dropped
//   • any failure keeps the last signals; "daily allowance used up" also stops requests
//     until 00:00 UTC (when Cloudflare resets it)
//   • empty box → signals reset
import { JUDGE } from '../config';
import { mockJudge, type MockMode } from './mock';
import type { JudgeFail, JudgeOk, JudgeResult } from './types';

export type Transport = (text: string, signal: AbortSignal) => Promise<JudgeResult>;

/** The real thing: POST /api/judge (the Vercel function). */
export const httpTransport: Transport = async (text, signal) => {
  let res: Response;
  try {
    res = await fetch('/api/judge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw signal.reason ?? err;
    return { ok: false, error: 'network', message: String(err), retries: 0 };
  }
  try {
    return (await res.json()) as JudgeResult;
  } catch {
    const hint = res.status === 404 ? ' — /api/judge가 없어요 (Vercel 배포에서만 있어요. 로컬은 ?mock)' : '';
    return { ok: false, error: 'upstream', message: `HTTP ${res.status}, JSON 아님${hint}`, retries: 0, status: res.status };
  }
};

export const mockTransport =
  (mode: MockMode): Transport =>
  (text, signal) =>
    mockJudge(text, signal, mode);

export type JudgePhase = 'idle' | 'typing' | 'waiting' | 'done' | 'skipped' | 'error';

/** Everything the ?debug panel shows. */
export interface JudgeView {
  phase: JudgePhase;
  /** Sentence the current result / error belongs to. */
  text: string;
  /** Last successful result (kept through later errors). */
  result: JudgeOk | null;
  resultText: string;
  fromCache: boolean;
  error: JudgeFail | null;
  /** Browser round trip of the last request (ms). */
  rttMs: number | null;
  /** Requests are skipped until this time (ms since epoch) after the daily allowance ran out. */
  quotaUntil: number | null;
  requests: number;
  cacheHits: number;
}

const QUOTA_KEY = 'hunjang.judgeQuotaUntil';

function nextUtcMidnight(): number {
  const d = new Date();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

export class JudgeClient {
  readonly view: JudgeView = {
    phase: 'idle',
    text: '',
    result: null,
    resultText: '',
    fromCache: false,
    error: null,
    rttMs: null,
    quotaUntil: null,
    requests: 0,
    cacheHits: 0,
  };

  /** Face hooks (set by main.ts). */
  onTyping: (typing: boolean) => void = () => {};
  onResult: (result: JudgeOk) => void = () => {};
  onEmpty: () => void = () => {};

  private listeners = new Set<(v: JudgeView) => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private controller: AbortController | null = null;
  private seq = 0;
  private cache = new Map<string, JudgeOk>();

  constructor(
    private transport: Transport,
    /** Non-null in ?mock mode (also keeps the quota lock out of localStorage). */
    readonly mock: MockMode | null,
  ) {
    if (!mock) {
      try {
        const until = Number(localStorage.getItem(QUOTA_KEY));
        if (until > Date.now()) this.view.quotaUntil = until;
      } catch {
        // Storage blocked: the lock just lasts for this page.
      }
    }
  }

  subscribe(fn: (v: JudgeView) => void): () => void {
    this.listeners.add(fn);
    fn(this.view);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.view);
  }

  get quotaActive(): boolean {
    return this.view.quotaUntil !== null && this.view.quotaUntil > Date.now();
  }

  /** Call on every edit of the message box. */
  input(raw: string): void {
    const text = raw.slice(0, JUDGE.maxChars);
    clearTimeout(this.timer);
    if (text.trim() === '') {
      this.cancel();
      this.onTyping(false);
      this.onEmpty();
      Object.assign(this.view, { phase: 'idle', text: '', error: null, fromCache: false });
      this.emit();
      return;
    }
    this.onTyping(true);
    this.view.phase = 'typing';
    this.emit();
    this.timer = setTimeout(() => void this.fire(text), JUDGE.debounceMs);
  }

  /** The box lost focus: stop the "looking at the message" pose (the pending judgement still runs). */
  blur(): void {
    this.onTyping(false);
  }

  private cancel(): void {
    this.seq++;
    this.controller?.abort(new DOMException('superseded', 'AbortError'));
    this.controller = null;
  }

  private markQuota(): void {
    this.view.quotaUntil = nextUtcMidnight();
    if (this.mock) return;
    try {
      localStorage.setItem(QUOTA_KEY, String(this.view.quotaUntil));
    } catch {
      // ignore
    }
  }

  private async fire(raw: string): Promise<void> {
    this.onTyping(false);
    const text = raw.trim();
    this.view.text = text;
    if (text.length < JUDGE.minChars) {
      this.view.phase = 'skipped';
      this.emit();
      return;
    }
    const hit = this.cache.get(text);
    if (hit) {
      this.cache.delete(text); // re-insert = most recently used
      this.cache.set(text, hit);
      this.view.cacheHits++;
      Object.assign(this.view, { phase: 'done', result: hit, resultText: text, fromCache: true, error: null, rttMs: 0 });
      this.onResult(hit);
      this.emit();
      return;
    }
    if (this.quotaActive) {
      Object.assign(this.view, {
        phase: 'error',
        error: { ok: false, error: 'quota', message: '오늘 무료 한도를 이미 다 써서 보내지 않았어요.', retries: 0 },
      });
      this.emit();
      return;
    }

    this.cancel();
    const id = this.seq;
    const controller = new AbortController();
    this.controller = controller;
    this.view.phase = 'waiting';
    this.view.requests++;
    this.emit();

    const { result, rttMs } = await this.send(text, controller);
    if (id !== this.seq || !result) return; // superseded (aborted) or a late answer: drop it
    this.controller = null;
    this.view.rttMs = rttMs;
    if (result.ok) {
      this.cache.set(text, result);
      if (this.cache.size > JUDGE.cacheSize) this.cache.delete(this.cache.keys().next().value!);
      Object.assign(this.view, { phase: 'done', result, resultText: text, fromCache: false, error: null });
      this.onResult(result);
    } else {
      if (result.error === 'quota') this.markQuota();
      Object.assign(this.view, { phase: 'error', error: result });
    }
    this.emit();
  }

  /** One request with the client timeout; null result = aborted by us. */
  private async send(text: string, controller: AbortController): Promise<{ result: JudgeResult | null; rttMs: number }> {
    const started = performance.now();
    const timeout = setTimeout(
      () => controller.abort(new DOMException('timeout', 'TimeoutError')),
      JUDGE.timeoutMs,
    );
    try {
      const result = await this.transport(text, controller.signal);
      return { result, rttMs: Math.round(performance.now() - started) };
    } catch (err) {
      const rttMs = Math.round(performance.now() - started);
      const reason = controller.signal.reason as DOMException | undefined;
      if (reason?.name === 'TimeoutError') {
        return { result: { ok: false, error: 'timeout', message: `${JUDGE.timeoutMs} ms 안에 답이 없었어요.`, retries: 0 }, rttMs };
      }
      if (controller.signal.aborted) return { result: null, rttMs };
      return { result: { ok: false, error: 'network', message: String(err), retries: 0 }, rttMs };
    } finally {
      clearTimeout(timeout);
    }
  }

  /** For the evaluation set: no debounce, no cache, does not touch the face. */
  async judgeOnce(text: string, stop?: AbortSignal): Promise<{ result: JudgeResult; rttMs: number }> {
    const controller = new AbortController();
    stop?.addEventListener('abort', () => controller.abort(new DOMException('stopped', 'AbortError')));
    const { result, rttMs } = await this.send(text, controller);
    const r: JudgeResult = result ?? { ok: false, error: 'network', message: '중지됨', retries: 0 };
    if (!r.ok && r.error === 'quota') {
      this.markQuota();
      this.emit();
    }
    return { result: r, rttMs };
  }
}
