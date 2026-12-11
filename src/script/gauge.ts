// ?script: the small "실시간 분석" gauge between the face and the message box (config GAUGE).
//
//   • four emotion bars (흐뭇 · 서운 · 노여움 · 놀람) and the politeness score (0–4)
//   • a red "반말 감지" badge and a "맞춤법 오류: <word>" badge that pop in and out
//
// It shows the judged values after the SignalGate (with &mock: the script keyframes as they
// are), each smoothed with the same springs as the face's emotion weights (EMOTION_BLEND), so the
// bars move together with the expression. The badges follow the event rules: in when the
// signal passes the 경악 rule's trigger, out below its release.
import { EMOTION_BLEND, ENGINE, GAUGE, SIGNAL_RULES, type SignalName } from '../config';
import { stepSpring } from '../ExpressionEngine';

type Signals = Partial<Record<SignalName, number>>;
type BadgeName = keyof typeof GAUGE.badges;

interface Bar {
  signal: SignalName;
  /** Value range shown as an empty → full bar. */
  max: number;
  settle: number;
  x: number;
  v: number;
  goal: number;
  fill: HTMLElement;
}

interface Badge {
  el: HTMLElement;
  on: boolean;
  trigger: number;
  release: number;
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

export class AnalysisGauge {
  readonly root: HTMLElement;
  private bars: Bar[] = [];
  private polite: Bar;
  private politeNum: HTMLElement;
  private judged = false;
  private badges: Record<BadgeName, Badge>;

  constructor(parent: HTMLElement = document.body) {
    this.root = el('div', 'gauge');
    this.root.setAttribute('aria-hidden', 'true');
    const badgeRow = el('div', 'gauge-badges');
    const panel = el('div', 'gauge-panel');
    panel.append(el('div', 'gauge-title', GAUGE.title));

    const row = (label: string, color: string, signal: SignalName, max: number, settle: number) => {
      const r = el('div', 'gauge-row');
      const track = el('span', 'gauge-track');
      const fill = el('span', 'gauge-fill');
      fill.style.background = color;
      track.append(fill);
      r.append(el('span', 'gauge-label', label), track);
      panel.append(r);
      return { r, bar: { signal, max, settle, x: 0, v: 0, goal: 0, fill } as Bar };
    };
    for (const b of GAUGE.bars) {
      const settle = EMOTION_BLEND.settleFor[b.emotion] ?? EMOTION_BLEND.settle;
      this.bars.push(row(b.label, b.color, b.emotion, 1, settle).bar);
    }
    const p = row(GAUGE.politeness.label, GAUGE.politeness.color, 'politeness', 4, EMOTION_BLEND.settle);
    p.r.classList.add('gauge-polite');
    this.polite = p.bar;
    this.politeNum = el('span', 'gauge-num', '–');
    p.r.append(this.politeNum);

    const badge = (name: BadgeName, className: string): Badge => {
      const rule = SIGNAL_RULES.find((r) => r.signal === name && r.sequence);
      const e = el('span', `gauge-badge ${className}`, GAUGE.badges[name]);
      e.addEventListener('animationend', () => {
        if (e.classList.contains('out')) e.classList.remove('out', 'in');
      });
      badgeRow.append(e);
      return { el: e, on: false, trigger: rule?.sequence?.trigger ?? 0.5, release: rule?.sequence?.release ?? 0.2 };
    };
    this.badges = { banmal: badge('banmal', 'ban'), spelling: badge('spelling', 'typo') };

    this.root.append(badgeRow, panel);
    parent.append(this.root);
  }

  /** New judged values (after the SignalGate) for the text they belong to. */
  set(signals: Signals, text: string): void {
    for (const b of [...this.bars, this.polite]) {
      const v = signals[b.signal];
      if (v !== undefined) b.goal = Math.min(b.max, Math.max(0, v));
    }
    if (signals.politeness !== undefined) this.judged = true;
    this.badge('banmal', signals.banmal);
    const typo = this.badges.spelling;
    const word = typoWord(text);
    const label = word ? `${GAUGE.badges.spelling}: ${word}` : GAUGE.badges.spelling;
    if (!typo.on || (signals.spelling ?? 1) >= typo.trigger) typo.el.textContent = label;
    this.badge('spelling', signals.spelling);
  }

  private badge(name: BadgeName, v: number | undefined): void {
    const b = this.badges[name];
    if (v === undefined) return;
    if (!b.on && v >= b.trigger) {
      b.on = true;
      b.el.classList.remove('out');
      b.el.classList.add('in');
    } else if (b.on && v < b.release) {
      this.hide(b);
    }
  }

  private hide(b: Badge): void {
    if (!b.on) return;
    b.on = false;
    b.el.classList.add('out');
  }

  /** Empty box: bars back to zero, badges out. */
  reset(): void {
    for (const b of [...this.bars, this.polite]) b.goal = 0;
    this.judged = false;
    this.hide(this.badges.banmal);
    this.hide(this.badges.spelling);
  }

  /** Once per frame (dt clamped like the director's, so a frame hitch slows both alike). */
  update(rawDt: number): void {
    const dt = Math.min(Math.max(rawDt, 0), ENGINE.maxDt);
    for (const b of [...this.bars, this.polite]) {
      [b.x, b.v] = stepSpring(b.x, b.v, b.goal, 4.7 / Math.max(b.settle, 0.02), 1, dt);
      b.fill.style.transform = `scaleX(${Math.min(1, Math.max(0, b.x / b.max)).toFixed(4)})`;
    }
    this.politeNum.textContent = this.judged ? Math.max(0, this.polite.x).toFixed(1) : '–';
  }
}
