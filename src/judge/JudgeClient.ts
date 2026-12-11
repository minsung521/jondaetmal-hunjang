// Browser side of stage F: turns keystrokes into a steady stream of judgements while typing.
//
//   • every edit: typing = true
//   • while typing: at most one judgement per JUDGE.throttleMs; a space or punctuation
//     (JUDGE.immediateAfter) judges at once
//   • typing stops: final judgement JUDGE.finalDelayMs after the last keystroke
//   • under JUDGE.minChars nothing is sent; the same sentence again → cached answer
//   • one request in flight at a time: a newer sentence waits and goes out the moment the
//     current answer arrives (so reactions keep coming even when the model is slower than the
//     throttle); the final judgement, a sentence end (. ! ? … ~) and an emptied box abort the
//     request in flight, and an answer that arrives for an aborted request is dropped
//   • any failure keeps the last signals; "daily allowance used up" also stops requests
//     until 00:00 UTC (when Cloudflare resets it)
//   • empty box → signals reset
import { JUDGE } from '../config';
import { mockJudge, type MockMode } from './mock';
import { endsSentence } from './signals';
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
  /** A request is out right now. */
  inFlight: boolean;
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
    inFlight: false,
  };

  /** Face hooks (set by main.ts). */
  onTyping: (typing: boolean) => void = () => {};
  /** text = the judged sentence; final = typing had stopped on it (the final judgement). */
  onResult: (result: JudgeOk, info: { text: string; final: boolean }) => void = () => {};
  onEmpty: () => void = () => {};

  private listeners = new Set<(v: JudgeView) => void>();
  private throttleTimer: ReturnType<typeof setTimeout> | undefined;
  private finalTimer: ReturnType<typeof setTimeout> | undefined;
  private latest = '';
  private lastSendAt = -Infinity;
  private inFlight: { id: number; text: string; controller: AbortController } | null = null;
  /** Newest sentence waiting for the request in flight to finish. */
  private pending: string | null = null;
  /** The request in flight is also the final judgement (typing stopped on that sentence). */
  private finalWanted = false;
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
    this.view.inFlight = this.inFlight !== null;
    for (const fn of this.listeners) fn(this.view);
  }

  get quotaActive(): boolean {
    return this.view.quotaUntil !== null && this.view.quotaUntil > Date.now();
  }

  /** Call on every edit of the message box. */
  input(raw: string): void {
    const text = raw.slice(0, JUDGE.maxChars);
    clearTimeout(this.finalTimer);
    if (text.trim() === '') {
      clearTimeout(this.throttleTimer);
      this.throttleTimer = undefined;
      this.latest = '';
      this.cancel();
      this.onTyping(false);
      this.onEmpty();
      Object.assign(this.view, { phase: 'idle', text: '', error: null, fromCache: false });
      this.emit();
      return;
    }
    this.latest = text;
    this.onTyping(true);
    this.view.phase = 'typing';
    if (JUDGE.immediateAfter.includes(text.slice(-1))) {
      // A word or a clause just ended: judge now. A finished sentence also replaces a request
      // still in flight for an older fragment (whose answer the SignalGate would mostly hold).
      clearTimeout(this.throttleTimer);
      this.throttleTimer = undefined;
      this.request(text, false, endsSentence(text));
    } else if (this.throttleTimer === undefined) {
      const wait = Math.max(0, this.lastSendAt + JUDGE.throttleMs - performance.now());
      this.throttleTimer = setTimeout(() => {
        this.throttleTimer = undefined;
        if (this.latest) this.request(this.latest, false);
      }, wait);
    }
    this.finalTimer = setTimeout(() => {
      clearTimeout(this.throttleTimer);
      this.throttleTimer = undefined;
      this.onTyping(false);
      this.request(this.latest, true);
    }, JUDGE.finalDelayMs);
    this.emit();
  }

  /**
   * Final judgement of the current text right now, without waiting JUDGE.finalDelayMs (a
   * ?script pause: the scripted typing has stopped there). Replaces a stale request in flight.
   */
  judgeNow(): void {
    clearTimeout(this.finalTimer);
    clearTimeout(this.throttleTimer);
    this.throttleTimer = undefined;
    if (!this.latest) return;
    this.onTyping(false);
    this.request(this.latest, true);
  }

  /** Forget cached answers (?script&mock: every take waits the same fake latency). */
  clearCache(): void {
    this.cache.clear();
  }

  /** The box lost focus: stop the "looking at the message" pose (pending judgements still run). */
  blur(): void {
    this.onTyping(false);
  }

  /** Abort the request in flight and forget the waiting one; its answer will be dropped. */
  private cancel(): void {
    this.seq++;
    this.pending = null;
    this.inFlight?.controller.abort(new DOMException('superseded', 'AbortError'));
    this.inFlight = null;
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

  private apply(text: string, result: JudgeOk, fromCache: boolean, final: boolean): void {
    Object.assign(this.view, { result, resultText: text, fromCache, error: null });
    if (this.view.phase !== 'typing') this.view.phase = 'done';
    this.onResult(result, { text, final });
  }

  /**
   * Judge `raw` now if possible; final = typing has stopped. final or supersede: abort a stale
   * request in flight instead of queueing behind it.
   */
  private request(raw: string, final: boolean, supersede = final): void {
    const text = raw.trim();
    if (text.length < JUDGE.minChars) {
      if (final) {
        this.view.phase = 'skipped';
        this.emit();
      }
      return;
    }
    const hit = this.cache.get(text);
    if (hit) {
      this.cache.delete(text); // re-insert = most recently used
      this.cache.set(text, hit);
      this.view.cacheHits++;
      if (final) this.view.phase = 'done';
      this.view.rttMs = 0;
      this.apply(text, hit, true, final);
      this.emit();
      return;
    }
    if (this.quotaActive) {
      Object.assign(this.view, {
        phase: final ? 'error' : this.view.phase,
        error: { ok: false, error: 'quota', message: '오늘 무료 한도를 이미 다 써서 보내지 않았어요.', retries: 0 },
      });
      this.emit();
      return;
    }
    if (this.inFlight) {
      if (this.inFlight.text === text) {
        if (final) this.finalWanted = true; // already asking exactly this
        return;
      }
      if (!supersede) {
        this.pending = text; // goes out when the current answer arrives
        return;
      }
      this.cancel(); // typing stopped or a sentence ended: the request in flight is stale
    }
    void this.send(text, final);
  }

  private async send(text: string, finalAtSend: boolean): Promise<void> {
    this.finalWanted = finalAtSend;
    const id = ++this.seq;
    const controller = new AbortController();
    this.inFlight = { id, text, controller };
    this.pending = null;
    this.lastSendAt = performance.now();
    this.view.text = text;
    if (finalAtSend) this.view.phase = 'waiting';
    this.view.requests++;
    this.emit();

    const { result, rttMs } = await this.send1(text, controller);
    if (id !== this.seq || !result) return; // aborted / superseded: drop the late answer
    const final = this.finalWanted;
    this.finalWanted = false;
    this.inFlight = null;
    this.view.rttMs = rttMs;
    if (result.ok) {
      this.cache.set(text, result);
      if (this.cache.size > JUDGE.cacheSize) this.cache.delete(this.cache.keys().next().value!);
      if (final) this.view.phase = 'done';
      this.apply(text, result, false, final);
    } else {
      if (result.error === 'quota') {
        this.markQuota();
        this.pending = null;
      }
      Object.assign(this.view, { phase: final || this.view.phase !== 'typing' ? 'error' : 'typing', error: result });
    }
    this.emit();
    // A newer sentence came in meanwhile: ask about it now.
    const next = this.pending;
    this.pending = null;
    if (next && next !== text) this.request(next, false);
  }

  /** One request with the client timeout; null result = aborted by us. */
  private async send1(text: string, controller: AbortController): Promise<{ result: JudgeResult | null; rttMs: number }> {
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
    const { result, rttMs } = await this.send1(text, controller);
    const r: JudgeResult = result ?? { ok: false, error: 'network', message: '중지됨', retries: 0 };
    if (!r.ok && r.error === 'quota') {
      this.markQuota();
      this.emit();
    }
    return { result: r, rttMs };
  }
}
