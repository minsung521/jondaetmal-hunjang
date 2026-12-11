// Stage E/F: judgement signals → morph targets, head pose and gaze, in layers.
//
//  1. Emotion layer (the base face): EMOTION_POSES blended by the emotion probabilities,
//     sharpened (p^γ, renormalised), each emotion's weight smoothed with its own spring
//     (surprise quick, moods slower), scaled by f(intensity). Absolute values: the model's
//     expression.intensity / headIntensity do not apply.
//  2. Lecture layer (events): SIGNAL_RULES sequences (반말, 압존법, 사물 존대, 흐뭇 nod) added on
//     top, scaled by expression.intensity / headIntensity as before.
//  3. Life: a 0.15 s pop whenever the top emotion changes, tiny idle noise, breathing, blinks.
//
// Every contribution is summed per engine channel (so "mouthSmile" and "mouthSmileLeft" add up
// instead of overwriting each other), clamped to 0..1, limited by the model's caps, and sent
// with one setTarget per channel.
import {
  CHANNEL_SPRINGS,
  EMOTIONS,
  EMOTION_BLEND,
  EMOTION_POP,
  EMOTION_POSES,
  ENGINE,
  HEAD_RIG,
  IDLE,
  IDLE_NOISE,
  SIGNAL_DEFAULTS,
  SIGNAL_RULES,
  TYPING,
  type Emotion,
  type HeadMotion,
  type HeadPose,
  type ModelExpression,
  type Reaction,
  type SignalName,
  type SignalRule,
} from '../config';
import { stepSpring, type ExpressionEngine } from '../ExpressionEngine';
import type { HeadRig } from '../head/HeadRig';

const POSE_KEYS = ['pitch', 'yaw', 'roll', 'forward'] as const;
type Pose = Required<HeadPose>;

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

/** What the ?debug panel shows about the blend. */
export interface DirectorDebug {
  /** Smoothed, sharpened emotion weights (sum ≈ 1). */
  weights: Record<Emotion, number>;
  /** Smoothed intensity (0..4) and the pose scale f(intensity). */
  intensity: number;
  scale: number;
  top: Emotion | null;
  /** Final morph targets per channel (after caps), non-zero ones. */
  morphs: Record<string, number>;
}

const zeroPose = (): Pose => ({ pitch: 0, yaw: 0, roll: 0, forward: 0 });

export class ExpressionDirector {
  readonly signals: Record<SignalName, number> = { ...SIGNAL_DEFAULTS };
  typing = false;
  /** Off = leave the engine alone (manual morph sliders in ?debug). */
  enabled = true;
  /** Latest gaze request from emotions/events/typing. */
  gaze: GazeRequest = { x: 0, y: 0, weight: 0 };
  /** Labels of what is currently reacting (for the debug panel). */
  activeRules: string[] = [];
  /** Slow-motion for inspecting sequences (1 = real time). */
  timeScale = 1;
  /** Idle motions; can be switched off while inspecting a still. */
  idleBlink = true;
  idleBreathing = true;
  idleNoise = true;
  /** Live-tunable copy of EMOTION_BLEND (?debug sliders). */
  readonly blend = { ...EMOTION_BLEND, settleFor: { ...EMOTION_BLEND.settleFor } };
  debug: DirectorDebug;

  private time = 0;
  private sequences = new Map<SignalRule, SequenceState>();
  private controlled = new Set<string>();
  private blink = { next: 2, closedUntil: -1, double: false };
  private weights = new Map<Emotion, { x: number; v: number }>(
    EMOTIONS.map((e) => [e, { x: e === 'neutral' ? 1 : 0, v: 0 }]),
  );
  private intensity = { x: 0, v: 0 };
  private top: Emotion | null = null;
  private popT = Infinity;
  private channelCache = new Map<string, string[]>();
  private noisePhases = new Map<string, number[]>();

  constructor(
    private engine: ExpressionEngine,
    public expression: ModelExpression,
    private rig: HeadRig | null,
    private rules: SignalRule[] = SIGNAL_RULES,
  ) {
    // A blink has to be quick; give that channel its own fast spring.
    engine.setTarget('eyeBlink', 0, { omega: IDLE.blink.omega });
    for (const [name, spring] of Object.entries(CHANNEL_SPRINGS)) engine.setTarget(name, 0, spring);
    this.debug = { weights: this.weightRecord(), intensity: 0, scale: 0, top: null, morphs: {} };
  }

  setSignals(values: Partial<Record<SignalName, number>>): void {
    Object.assign(this.signals, values);
  }

  resetSignals(): void {
    Object.assign(this.signals, SIGNAL_DEFAULTS);
    this.typing = false;
  }

  /** Engine channel names a requested morph name drives (combined names → both sides). */
  private channels(name: string): string[] {
    let out = this.channelCache.get(name);
    if (!out) {
      out = this.engine.resolve(name).map((c) => c.name);
      this.channelCache.set(name, out);
    }
    return out;
  }

  private addMorphs(into: Map<string, number>, morphs: Record<string, number> | undefined, scale: number): void {
    if (!morphs || scale === 0) return;
    for (const [name, v] of Object.entries(morphs)) {
      for (const ch of this.channels(name)) into.set(ch, (into.get(ch) ?? 0) + v * scale);
    }
  }

  /** Smooth noise in −1..1, different per key (three incommensurate sines). */
  private noise(key: string): number {
    let ph = this.noisePhases.get(key);
    if (!ph) {
      ph = [Math.random(), Math.random(), Math.random()].map((r) => r * Math.PI * 2);
      this.noisePhases.set(key, ph);
    }
    const w = 2 * Math.PI * IDLE_NOISE.speed * this.time;
    return 0.5 * Math.sin(w * 0.73 + ph[0]) + 0.3 * Math.sin(w * 1.37 + ph[1]) + 0.2 * Math.sin(w * 2.11 + ph[2]);
  }

  private weightRecord(): Record<Emotion, number> {
    return Object.fromEntries(EMOTIONS.map((e) => [e, this.weights.get(e)!.x])) as Record<Emotion, number>;
  }

  update(rawDt: number): void {
    // Same cap as the engine: on a slow frame time runs a little slow instead of skipping a
    // whole phase (the 0.4 s shock must still show on a phone dropping frames).
    const dt = Math.min(Math.max(rawDt, 0), ENGINE.maxDt) * this.timeScale;
    this.time += dt;
    if (!this.enabled) return;

    const emotion = new Map<string, number>(); // absolute (no model intensity)
    const events = new Map<string, number>(); // × expression.intensity (except exempt)
    const direct = new Map<string, number>(); // pop, noise, blink: as is
    const emoPose = zeroPose();
    const evPose = zeroPose();
    const offset = zeroPose();
    let gx = 0;
    let gy = 0;
    let gw = 0;
    this.activeRules = [];
    /** Caps raised by the event phases running now (e.g. 경악 may open the jaw further). */
    const capRaise = new Map<string, number>();

    // 1. Emotion layer.
    const b = this.blend;
    const p = EMOTIONS.map((e) => Math.max(0, this.signals[e] ?? 0));
    const sharp = p.map((x) => x ** b.gamma);
    const sum = sharp.reduce((a, c) => a + c, 0);
    const goal = sum > 1e-6 ? sharp.map((x) => x / sum) : EMOTIONS.map((e) => (e === 'neutral' ? 1 : 0));
    if (sum > 1e-6) {
      const k = p.indexOf(Math.max(...p));
      const now = EMOTIONS[k];
      if (this.top !== null && now !== this.top && now !== 'neutral' && p[k] >= EMOTION_POP.minProbability) {
        this.popT = 0;
      }
      this.top = now;
    }
    EMOTIONS.forEach((e, i) => {
      const w = this.weights.get(e)!;
      const settle = b.settleFor[e] ?? b.settle;
      [w.x, w.v] = stepSpring(w.x, w.v, goal[i], 4.7 / Math.max(settle, 0.02), 1, dt);
    });
    const iGoal = Math.min(4, Math.max(0, this.signals.intensity ?? 0));
    [this.intensity.x, this.intensity.v] = stepSpring(
      this.intensity.x,
      this.intensity.v,
      iGoal,
      4.7 / Math.max(b.intensitySettle, 0.02),
      1,
      dt,
    );
    const scale = b.fMin + (b.fMax - b.fMin) * Math.min(1, Math.max(0, this.intensity.x / 4));
    for (const e of EMOTIONS) {
      const w = Math.max(0, this.weights.get(e)!.x) * scale;
      if (w < 1e-4) continue;
      const pose: Reaction = EMOTION_POSES[e];
      this.addMorphs(emotion, pose.morphs, w);
      for (const key of POSE_KEYS) emoPose[key] += (pose.head?.[key] ?? 0) * w;
      if (pose.gaze) {
        gx += (pose.gaze.x ?? 0) * w;
        gy += (pose.gaze.y ?? 0) * w;
        gw += w;
      }
    }
    if (this.top && this.top !== 'neutral') this.activeRules.push(`감정: ${this.top} (강도 ${this.intensity.x.toFixed(1)})`);

    // 2. Lecture events.
    const addEvent = (r: Reaction, a: number, motionTime: number, phaseLength?: number) => {
      if (a <= 0) return;
      this.addMorphs(events, r.morphs, a);
      for (const key of POSE_KEYS) evPose[key] += (r.head?.[key] ?? 0) * a;
      if (r.gaze) {
        gx += (r.gaze.x ?? 0) * a;
        gy += (r.gaze.y ?? 0) * a;
        gw += a;
      }
      if (r.motion) this.addMotion(offset, r.motion, a, motionTime, phaseLength);
    };
    for (const rule of this.rules) {
      const a = activation(this.signals[rule.signal], rule.from, rule.to);
      if (rule.reaction) {
        addEvent(rule.reaction, a, this.time);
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
          // A finished last phase with a duration simply stops contributing (until re-armed).
          if (phase.duration === undefined || t < phase.duration) {
            addEvent(phase, a, t, phase.duration);
            for (const [name, cap] of Object.entries(phase.caps ?? {})) {
              for (const ch of this.channels(name)) capRaise.set(ch, Math.max(cap, capRaise.get(ch) ?? 0));
            }
            this.activeRules.push(`${rule.label} [${k + 1}/${phases.length}]`);
          }
          st.t += dt;
        }
      }
    }

    // Typing: eyes drift toward the message box, only partly.
    if (this.typing) {
      gx += (TYPING.gaze?.x ?? 0) * TYPING.weight;
      gy += (TYPING.gaze?.y ?? 0) * TYPING.weight;
      gw += TYPING.weight;
      this.activeRules.push('입력 중: 시선 살짝 아래로');
    }

    // 3. Life: pop on a new top emotion, idle noise, blinks, breathing.
    if (this.popT < EMOTION_POP.duration) {
      const env = Math.sin((Math.PI * this.popT) / EMOTION_POP.duration);
      this.addMorphs(direct, EMOTION_POP.morphs, env);
      this.popT += dt;
    }
    if (this.idleNoise) {
      for (const [name, amp] of Object.entries(IDLE_NOISE.morphs)) {
        this.addMorphs(direct, { [name]: ((this.noise(name) + 1) / 2) * amp }, 1);
      }
      for (const key of ['pitch', 'yaw', 'roll'] as const) offset[key] += this.noise(`head.${key}`) * IDLE_NOISE.head[key];
    }
    if (this.idleBlink) this.addMorphs(direct, { eyeBlink: this.blinkValue() }, 1);
    const br = IDLE.breathing;
    const breath = this.idleBreathing ? Math.sin((2 * Math.PI * this.time) / br.period) : 0;
    offset.pitch += br.pitch * breath;
    offset.forward += br.forward * breath;

    // Morphs: per channel, emotion + events × intensity + direct → clamp 0..1 → cap.
    const ex = this.expression;
    const caps = new Map<string, number>();
    for (const [name, cap] of Object.entries(ex.caps)) {
      for (const ch of this.channels(name)) caps.set(ch, Math.min(cap, caps.get(ch) ?? Infinity));
    }
    for (const [ch, raised] of capRaise) if (caps.has(ch)) caps.set(ch, Math.max(caps.get(ch)!, raised));
    const exempt = new Set(ex.exempt.flatMap((n) => this.channels(n)));
    const out: Record<string, number> = {};
    for (const ch of new Set([...this.controlled, ...emotion.keys(), ...events.keys(), ...direct.keys()])) {
      this.controlled.add(ch);
      const ev = (events.get(ch) ?? 0) * (exempt.has(ch) ? 1 : ex.intensity);
      let v = clamp((emotion.get(ch) ?? 0) + ev + (direct.get(ch) ?? 0), 0, 1);
      const cap = caps.get(ch);
      if (cap !== undefined) v = Math.min(v, cap);
      this.engine.setTarget(ch, v);
      if (v > 0.005) out[ch] = v;
    }

    // Head: emotion pose (absolute) + event pose × headIntensity, limited; motions on top.
    if (this.rig) {
      const lim = HEAD_RIG.limits;
      const goal: HeadPose = {};
      for (const key of POSE_KEYS) goal[key] = clamp(emoPose[key] + evPose[key] * ex.headIntensity, -lim[key], lim[key]);
      this.rig.setGoal(goal);
      const off: HeadPose = {};
      for (const key of POSE_KEYS) off[key] = offset[key] * ex.headIntensity;
      this.rig.setOffset(off);
    }

    // Gaze: weighted target; weights above 1 are normalised.
    const norm = gw > 1 ? 1 / gw : 1;
    this.gaze = { x: clamp(gx * norm, -1, 1), y: clamp(gy * norm, -1, 1), weight: clamp(gw, 0, 1) };

    this.debug = { weights: this.weightRecord(), intensity: this.intensity.x, scale, top: this.top, morphs: out };
  }

  private addMotion(offset: Pose, m: HeadMotion, a: number, t: number, length?: number): void {
    if (m.kind === 'snap') {
      // Step response of an underdamped spring: jolts to the amplitude, overshoots, settles;
      // eases back to 0 over the last 0.25 s of the phase.
      const zeta = Math.min(m.damping ?? 0.35, 0.99);
      const w = 2 * Math.PI * m.frequency;
      const wd = w * Math.sqrt(1 - zeta * zeta);
      const step = 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + ((zeta * w) / wd) * Math.sin(wd * t));
      const out = length !== undefined ? Math.min(1, Math.max(0, (length - t) / 0.25)) : 1;
      offset.pitch += m.amplitude * a * step * out;
      return;
    }
    let env = a * Math.exp(-(m.decay ?? 0) * t);
    // Ease in/out so a timed motion does not start or stop with a jump.
    const easeIn = m.kind === 'tremble' ? 0.03 : 0.08;
    if (length !== undefined) env *= Math.min(1, t / easeIn) * Math.min(1, Math.max(0, (length - t) / 0.25));
    const wave = m.amplitude * env * Math.sin(2 * Math.PI * m.frequency * t);
    if (m.kind === 'nod') offset.pitch += wave;
    else if (m.kind === 'tremble') {
      offset.yaw += wave;
      offset.roll += m.amplitude * env * 0.6 * Math.sin(2 * Math.PI * m.frequency * 1.31 * t + 1.1);
    } else offset.yaw += wave;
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
