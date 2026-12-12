// ?script: the small "실시간 분석" gauge between the face and the message box (config GAUGE).
//
//   • four emotion bars (흐뭇 · 서운 · 노여움 · 놀람) with percentages to one decimal, and politeness (0–4)
//   • a blinking dot by the title while the script is being typed (judging)
//   • "응답 214ms" under it: the response time of the last judgement
//   • a red "반말 감지 93%" badge and a "맞춤법 오류: <word> 93%" badge that pop in and out
//
// It reads like a real model's output: every judge answer is a tick (gaugeTick.ts) and the numbers
// change only then — they jump a little (pop, overshoot) and count up / down to the new value in
// GAUGE.tick.animateS, with the bars moving alike, and stay put between ticks. It shows the judged values after the SignalGate; with
// &mock the keyframe values plus a small per-tick wobble and a believable response time, without
// it the real values and the real round trip. The badges follow the event rules: in when the
// signal passes the 경악 rule's trigger, out below its release.
import { ENGINE, GAUGE, SIGNAL_RULES, type SignalName } from '../config';
import { fakeResponseMs, gaugeReading, type GaugeReading } from './gaugeTick';

type Signals = Partial<Record<SignalName, number>>;
type BadgeName = keyof typeof GAUGE.badges;

/** A shown number that counts to its target in GAUGE.tick.animateS after each tick. */
interface Counter {
  from: number;
  to: number;
  now: number;
  t: number;
  /** Value of a full bar. */
  max: number;
  fill: HTMLElement;
  num: HTMLElement;
  format: (v: number) => string;
}

interface Badge {
  el: HTMLElement;
  on: boolean;
  trigger: number;
  release: number;
}

export interface GaugeTickLog {
  /** performance.now() of the tick. */
  t: number;
  text: string;
  reading: GaugeReading;
  ms: number | null;
  badges: string[];
}

function el(tag: string, className: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The first listed misspelling in the message, if any. */
export function typoWord(text: string): string | null {
  let best: { word: string; at: number } | null = null;
  for (const word of GAUGE.typoWords) {
    const at = text.indexOf(word);
    if (at >= 0 && (!best || at < best.at)) best = { word, at };
  }
  return best?.word ?? null;
}

/** easeOutBack: passes the target by a little and settles (GAUGE.tick.overshoot). */
const easeOut = (k: number) => {
  const c1 = 1.70158 * GAUGE.tick.overshoot;
  return 1 + (c1 + 1) * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};

export class AnalysisGauge {
  readonly root: HTMLElement;
  /** Every tick so far (for checking takes: hunjangGauge.log). */
  readonly log: GaugeTickLog[] = [];
  private emotions: Counter[] = [];
  private polite: Counter;
  private judged = false;
  private lastKey = '';
  private live: HTMLElement;
  private ms: HTMLElement;
  private badges: Record<BadgeName, Badge>;

  /** mock: wobble the keyframe values and show a made-up response time (&mock). */
  constructor(
    private readonly mock: boolean,
    parent: HTMLElement = document.body,
  ) {
    this.root = el('div', 'gauge');
    this.root.setAttribute('aria-hidden', 'true');
    const panel = el('div', 'gauge-panel');
    const title = el('div', 'gauge-title', GAUGE.title);
    this.live = el('span', 'gauge-live');
    title.append(this.live);
    panel.append(title);

    const row = (label: string, color: string, max: number, format: (v: number) => string): { r: HTMLElement; c: Counter } => {
      const r = el('div', 'gauge-row');
      const track = el('span', 'gauge-track');
      const fill = el('span', 'gauge-fill');
      fill.style.background = color;
      track.append(fill);
      const num = el('span', 'gauge-num', '–');
      r.append(el('span', 'gauge-label', label), track, num);
      panel.append(r);
      return { r, c: { from: 0, to: 0, now: 0, t: Infinity, max, fill, num, format } };
    };
    for (const b of GAUGE.bars) this.emotions.push(row(b.label, b.color, 100, (v) => `${v.toFixed(1)}%`).c);
    const p = row(GAUGE.politeness.label, GAUGE.politeness.color, 4, (v) => v.toFixed(1));
    p.r.classList.add('gauge-polite');
    this.polite = p.c;
    this.ms = el('div', 'gauge-ms', `${GAUGE.responseLabel} –`);
    panel.append(this.ms);

    const badgeCol = el('div', 'gauge-badges');
    const badge = (name: BadgeName, className: string): Badge => {
      const rule = SIGNAL_RULES.find((r) => r.signal === name && r.sequence);
      const e = el('span', `gauge-badge ${className}`, GAUGE.badges[name]);
      e.addEventListener('animationend', () => {
        if (e.classList.contains('out')) e.classList.remove('out', 'in');
      });
      badgeCol.append(e);
      return { el: e, on: false, trigger: rule?.sequence?.trigger ?? 0.5, release: rule?.sequence?.release ?? 0.2 };
    };
    this.badges = { banmal: badge('banmal', 'ban'), spelling: badge('spelling', 'typo') };

    this.root.append(panel, badgeCol);
    parent.append(this.root);
  }

  /**
   * A judgement arrived (a tick): judged values after the SignalGate, the text they belong to and
   * the request's round trip (null = from the cache / unknown).
   */
  set(signals: Signals, text: string, rttMs: number | null): void {
    // The same answer again (a cached sentence after a trailing space, a resumed pause) is not a
    // new judgement: no tick. A final answer that lets the SignalGate through differs, so it ticks.
    const key = `${text}|${Object.entries(signals)
      .map(([k, v]) => `${k}:${(v ?? 0).toFixed(4)}`)
      .sort()
      .join(',')}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const r = gaugeReading(signals, this.mock);
    GAUGE.bars.forEach((b, i) => this.count(this.emotions[i], r.pct[b.emotion as keyof typeof r.pct] ?? 0));
    if (r.politeness !== null) {
      this.count(this.polite, r.politeness);
      this.judged = true;
    }
    const ms = this.mock ? fakeResponseMs() : rttMs;
    if (ms !== null && ms > 0) this.ms.textContent = `${GAUGE.responseLabel} ${ms}ms`;

    this.badge('banmal', signals.banmal, `${GAUGE.badges.banmal} ${(r.banmal ?? 0).toFixed(1)}%`);
    const word = typoWord(text);
    const typoLabel = `${word ? `${GAUGE.badges.spelling}: ${word}` : GAUGE.badges.spelling} ${(r.spelling ?? 0).toFixed(1)}%`;
    const typo = this.badges.spelling;
    // Once shown, keep the word it popped up with while the signal is merely held.
    this.badge('spelling', signals.spelling, !typo.on || (signals.spelling ?? 1) >= typo.trigger ? typoLabel : undefined);

    this.log.push({
      t: performance.now(),
      text,
      reading: r,
      ms: ms ?? null,
      badges: (Object.keys(this.badges) as BadgeName[]).filter((n) => this.badges[n].on).map((n) => this.badges[n].el.textContent ?? ''),
    });
  }

  /** Blinking dot by the title: on while the script is typed (being judged). */
  setLive(on: boolean): void {
    this.live.classList.toggle('on', on);
  }

  private count(c: Counter, to: number): void {
    if (c.to === to) return;
    // The number jumps: a small pop, a harder one for a big change (GAUGE.tick.bigPp).
    const big = Math.abs(to - c.to) >= (c.max === 100 ? GAUGE.tick.bigPp : GAUGE.tick.bigPp / 25);
    if (this.judged) {
      c.num.classList.remove('pop', 'pop-big');
      void c.num.offsetWidth; // restart the animation
      c.num.classList.add(big ? 'pop-big' : 'pop');
    }
    c.from = c.now;
    c.to = to;
    c.t = 0;
  }

  private badge(name: BadgeName, v: number | undefined, label?: string): void {
    const b = this.badges[name];
    if (v === undefined) return;
    if (!b.on && v >= b.trigger) {
      b.on = true;
      b.el.classList.remove('out');
      b.el.classList.add('in');
    } else if (b.on && v < b.release) {
      this.hide(b);
      return;
    }
    if (b.on && label) b.el.textContent = label;
  }

  private hide(b: Badge): void {
    if (!b.on) return;
    b.on = false;
    b.el.classList.add('out');
  }

  /** Empty box: numbers back to "–", bars to zero, badges out. */
  reset(): void {
    for (const c of [...this.emotions, this.polite]) this.count(c, 0);
    this.judged = false;
    this.lastKey = '';
    this.ms.textContent = `${GAUGE.responseLabel} –`;
    this.hide(this.badges.banmal);
    this.hide(this.badges.spelling);
  }

  /** Once per frame (dt clamped like the director's, so a frame hitch slows both alike). */
  update(rawDt: number): void {
    const dt = Math.min(Math.max(rawDt, 0), ENGINE.maxDt);
    for (const c of [...this.emotions, this.polite]) {
      if (c.t < GAUGE.tick.animateS) {
        c.t += dt;
        c.now = c.from + (c.to - c.from) * easeOut(Math.min(1, c.t / GAUGE.tick.animateS));
      } else c.now = c.to;
      c.fill.style.transform = `scaleX(${Math.min(1, Math.max(0, c.now / c.max)).toFixed(4)})`;
      c.num.textContent = this.judged ? c.format(Math.min(c.max, Math.max(0, c.now))) : '–';
    }
  }
}
