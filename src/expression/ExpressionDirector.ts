// Stage E: turns judgement signals into morph targets, head pose and gaze.
//
// Each SIGNAL_RULES entry maps one signal to an activation (0..1) and a reaction (morphs, head
// pose, gaze, nod/shake), either steady or as a timed sequence. Every frame:
//   1. all contributions to the same morph are summed and clamped to 0..1,
//   2. multiplied by the model's intensity (except exempt morphs such as eyeBlink),
//   3. limited by the model's per-morph cap,
//   4. sent to the engine with one setTarget per morph.
// Head pose goals are summed, limited and scaled by the model's headIntensity; motions
// (nod/shake/breathing) are added on top. Idle breathing and blinking always run.
import {
  CHANNEL_SPRINGS,
  ENGINE,
  HEAD_RIG,
  IDLE,
  SIGNAL_DEFAULTS,
  SIGNAL_RULES,
  TYPING,
  type HeadMotion,
  type HeadPose,
  type ModelExpression,
  type Reaction,
  type SignalName,
  type SignalRule,
} from '../config';
import type { ExpressionEngine } from '../ExpressionEngine';
import type { HeadRig } from '../head/HeadRig';

const POSE_KEYS = ['pitch', 'yaw', 'roll', 'forward'] as const;

interface SequenceState {
  active: boolean;
  t: number;
}

export interface GazeRequest {
  x: number;
  y: number;
  /** 0 = leave the gaze to the pointer, 1 = fully this direction. */
  weight: number;
}

export class ExpressionDirector {
  readonly signals: Record<SignalName, number> = { ...SIGNAL_DEFAULTS };
  typing = false;
  /** Off = leave the engine alone (manual morph sliders in ?debug). */
  enabled = true;
  /** Latest gaze request from signals/typing. */
  gaze: GazeRequest = { x: 0, y: 0, weight: 0 };
  /** Labels of the rules currently reacting (for the debug panel). */
  activeRules: string[] = [];
  /** Slow-motion for inspecting sequences (1 = real time). */
  timeScale = 1;
  /** Idle motions; can be switched off while inspecting a still. */
  idleBlink = true;
  idleBreathing = true;

  private time = 0;
  private sequences = new Map<SignalRule, SequenceState>();
  private controlled = new Set<string>();
  private blink = { next: 2, closedUntil: -1, double: false };

  constructor(
    private engine: ExpressionEngine,
    public expression: ModelExpression,
    private rig: HeadRig | null,
    private rules: SignalRule[] = SIGNAL_RULES,
  ) {
    // A blink has to be quick; give that channel its own fast spring.
    engine.setTarget('eyeBlink', 0, { omega: IDLE.blink.omega });
    for (const [name, spring] of Object.entries(CHANNEL_SPRINGS)) engine.setTarget(name, 0, spring);
    for (const r of rules) {
      for (const reaction of [r.reaction, ...(r.sequence?.phases ?? [])]) {
        for (const name of Object.keys(reaction?.morphs ?? {})) this.controlled.add(name);
      }
    }
    this.controlled.add('eyeBlink');
  }

  setSignals(values: Partial<Record<SignalName, number>>): void {
    Object.assign(this.signals, values);
  }

  resetSignals(): void {
    Object.assign(this.signals, SIGNAL_DEFAULTS);
    this.typing = false;
  }

  update(rawDt: number): void {
    // Same cap as the engine: on a slow frame time runs a little slow instead of skipping a
    // whole phase (the 0.4 s shock must still show on a phone dropping frames).
    const dt = Math.min(Math.max(rawDt, 0), ENGINE.maxDt) * this.timeScale;
    this.time += dt;
    if (!this.enabled) return;

    const morphs = new Map<string, number>();
    const pose: Required<HeadPose> = { pitch: 0, yaw: 0, roll: 0, forward: 0 };
    const offset: Required<HeadPose> = { pitch: 0, yaw: 0, roll: 0, forward: 0 };
    let gx = 0;
    let gy = 0;
    let gw = 0;
    this.activeRules = [];

    const add = (r: Reaction, a: number, motionTime: number, phaseLength?: number) => {
      if (a <= 0) return;
      for (const [name, v] of Object.entries(r.morphs ?? {})) morphs.set(name, (morphs.get(name) ?? 0) + v * a);
      for (const k of POSE_KEYS) pose[k] += (r.head?.[k] ?? 0) * a;
      if (r.gaze) {
        gx += (r.gaze.x ?? 0) * a;
        gy += (r.gaze.y ?? 0) * a;
        gw = Math.max(gw, a);
      }
      if (r.motion) this.addMotion(offset, r.motion, a, motionTime, phaseLength);
    };

    for (const rule of this.rules) {
      const a = activation(this.signals[rule.signal], rule.from, rule.to);
      if (rule.reaction) {
        add(rule.reaction, a, this.time);
        if (a > 0.05) this.activeRules.push(rule.label);
      }
      if (rule.sequence) {
        let st = this.sequences.get(rule);
        if (!st) this.sequences.set(rule, (st = { active: false, t: 0 }));
        if (!st.active && a >= rule.sequence.trigger) {
          st.active = true;
          st.t = 0;
        } else if (st.active && a < rule.sequence.release) {
          st.active = false;
        }
        if (st.active) {
          const phases = rule.sequence.phases;
          let t = st.t;
          let k = 0;
          while (k < phases.length - 1 && phases[k].duration !== undefined && t >= phases[k].duration!) {
            t -= phases[k].duration!;
            k++;
          }
          const phase = phases[k];
          // A finished last phase with a duration simply stops contributing.
          if (phase.duration === undefined || t < phase.duration) add(phase, a, t, phase.duration);
          this.activeRules.push(`${rule.label} [${k + 1}/${phases.length}]`);
          st.t += dt;
        }
      }
    }

    if (this.typing) {
      add(TYPING, 1, this.time);
      this.activeRules.push('입력 중: 시선 아래로');
    }

    // Idle: blinking (as a morph contribution) and breathing (as a head offset).
    if (this.idleBlink) morphs.set('eyeBlink', (morphs.get('eyeBlink') ?? 0) + this.blinkValue());
    const b = IDLE.breathing;
    const breath = this.idleBreathing ? Math.sin((2 * Math.PI * this.time) / b.period) : 0;
    offset.pitch += b.pitch * breath;
    offset.forward += b.forward * breath;

    // Morphs: sum → clamp 0..1 → model intensity → per-morph cap.
    const ex = this.expression;
    for (const name of new Set([...this.controlled, ...morphs.keys()])) {
      this.controlled.add(name);
      let v = clamp(morphs.get(name) ?? 0, 0, 1);
      if (!ex.exempt.includes(name)) v *= ex.intensity;
      const cap = ex.caps[name];
      if (cap !== undefined) v = Math.min(v, cap);
      this.engine.setTarget(name, v);
    }

    // Head: goals limited and scaled; offsets from motions scaled too (breathing is tiny).
    if (this.rig) {
      const lim = HEAD_RIG.limits;
      const goal: HeadPose = {};
      for (const k of POSE_KEYS) goal[k] = clamp(pose[k], -lim[k], lim[k]) * ex.headIntensity;
      this.rig.setGoal(goal);
      const off: HeadPose = {};
      for (const k of POSE_KEYS) off[k] = offset[k] * ex.headIntensity;
      this.rig.setOffset(off);
    }

    this.gaze = { x: clamp(gx, -1, 1), y: clamp(gy, -1, 1), weight: clamp(gw, 0, 1) };
  }

  private addMotion(offset: Required<HeadPose>, m: HeadMotion, a: number, t: number, length?: number): void {
    let env = a * Math.exp(-(m.decay ?? 0) * t);
    // Ease in/out so a timed motion does not start or stop with a jump.
    if (length !== undefined) env *= Math.min(1, t / 0.08) * Math.min(1, Math.max(0, (length - t) / 0.25));
    const wave = m.amplitude * env * Math.sin(2 * Math.PI * m.frequency * t);
    if (m.kind === 'nod') offset.pitch += wave;
    else offset.yaw += wave;
  }

  /** 1 while the lids should be shut, else 0; schedules the next blink. */
  private blinkValue(): number {
    const cfg = IDLE.blink;
    if (this.time < this.blink.closedUntil) return 1;
    if (this.time >= this.blink.next) {
      this.blink.closedUntil = this.time + cfg.closed;
      if (this.blink.double) {
        this.blink.double = false;
        this.blink.next = this.time + cfg.minInterval + Math.random() * (cfg.maxInterval - cfg.minInterval);
      } else if (Math.random() < cfg.doubleChance) {
        this.blink.double = true;
        this.blink.next = this.time + cfg.closed + 0.18;
      } else {
        this.blink.next = this.time + cfg.minInterval + Math.random() * (cfg.maxInterval - cfg.minInterval);
      }
      return 1;
    }
    return 0;
  }
}

export function activation(value: number, from: number, to: number): number {
  return clamp((value - from) / (to - from), 0, 1);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
