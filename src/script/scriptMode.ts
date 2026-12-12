// ?script=<id>: recording mode for the short-form demos (iPhone screen recording).
//
// Everything but the face and the message box is hidden; the box sits at 65 % of a 9:16 Reels
// crop, clear of the caption (SCRIPT.reel). A tap anywhere starts the script (the hint goes away):
// it is typed into the box one syllable at a time (SCRIPT.charsPerSecond), pausing at each "|"
// (SCRIPT.pauseMs) and holding SCRIPT.holdMs after the last character. The box is read-only and
// never focused, so the phone keyboard never comes up. The judge runs as usual (real model, or
// the fixed keyframe answers with &mock); at each pause the final judgement goes out at once
// (so with &mock the face reacts SCRIPT.mockLatencyMs after the pause's last character, every
// take). Tap again after the end to restart.
//
// &timing adds a small read-out: for each pause, how long after its last character the
// judgement arrived and the face had made half of its change (also in hunjang.scriptTimings).
import * as THREE from 'three';
import { SCRIPT, SCRIPTS, VIEW } from '../config';
import type { ExpressionDirector } from '../expression/ExpressionDirector';
import type { FaceParts } from '../face/FaceParts';
import type { JudgeClient } from '../judge/JudgeClient';
import type { Stage } from '../stage';

export interface PauseTiming {
  pause: number;
  /** What is on screen at this pause. */
  text: string;
  /** performance.now() when the pause's last character appeared. */
  tChar: number;
  /** Seconds from tChar until the judgement of exactly this text arrived. */
  answer?: number;
  /** Seconds from tChar until the face had made half of its largest change in the window. */
  face50?: number;
  /** Largest change (sum of |Δmorph|) seen in the window. */
  change?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Seconds after a pause's last character that count as "its" reaction. */
const WINDOW_S = 2.5;

/** Camera on the face for a portrait phone (SCRIPT.frame), refitted on resize. */
function frameFace(stage: Stage, parts: FaceParts): void {
  const fit = () => {
    const lids = parts.eyelids.debugLids();
    const a = lids[0].pivot.getWorldPosition(new THREE.Vector3());
    const b = lids[1].pivot.getWorldPosition(new THREE.Vector3());
    const ed = a.distanceTo(b);
    const target = a.add(b).multiplyScalar(0.5);
    target.y += SCRIPT.frame.lookDown * ed;
    const vHalf = THREE.MathUtils.degToRad(VIEW.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * (window.innerWidth / window.innerHeight));
    const d = Math.max((SCRIPT.frame.width * ed) / 2 / Math.tan(hHalf), (SCRIPT.frame.height * ed) / 2 / Math.tan(vHalf));
    stage.controls.target.copy(target);
    stage.camera.position.set(target.x, target.y, target.z + d);
    stage.controls.update();
  };
  fit();
  window.addEventListener('resize', () => requestAnimationFrame(fit));
}

export function startScriptMode(opts: {
  id: string;
  box: HTMLInputElement;
  director: ExpressionDirector;
  judge: JudgeClient;
  stage: Stage;
  parts: FaceParts;
  timing: boolean;
}): PauseTiming[] {
  const { box, director, judge } = opts;
  frameFace(opts.stage, opts.parts);
  const script = SCRIPTS[opts.id];
  const timings: PauseTiming[] = [];
  document.body.classList.add('script-mode');
  // Reels crop (SCRIPT.reel): the bubble's top at `bubbleTop` of a 9:16 frame centred on the
  // screen, the gauge right above it. (% here is of the viewport height, for fixed elements.)
  const { aspect, bubbleTop, gaugeGapPx } = SCRIPT.reel;
  const frameH = `min(100%, 100vw / ${aspect})`;
  const fromMid = bubbleTop - 0.5;
  document.body.style.setProperty('--reel-bubble-top', `calc(50% + ${fromMid} * ${frameH})`);
  document.body.style.setProperty('--reel-gauge-bottom', `calc(50% - ${fromMid} * ${frameH} + ${gaugeGapPx}px)`);
  box.readOnly = true;
  box.tabIndex = -1;
  box.blur();
  box.value = '';
  // The single-line box can't show a long sentence; a wrapping bubble shows what is typed.
  const bubble = document.createElement('div');
  bubble.className = 'script-text';
  box.parentElement?.append(bubble);
  const show = () => {
    bubble.textContent = box.value;
    const caret = document.createElement('span');
    caret.className = 'script-caret';
    bubble.append(caret);
  };
  show();

  const tap = document.createElement('div');
  tap.className = 'script-tap';
  tap.innerHTML = '<span class="script-hint">탭하면 시작</span>';
  document.body.append(tap);
  const hint = tap.querySelector('.script-hint') as HTMLSpanElement;

  const readout = document.createElement('div');
  readout.className = 'script-timing';
  if (opts.timing) document.body.append(readout);

  // Judgement arrival per pause text.
  const prevResult = judge.onResult;
  judge.onResult = (result, info) => {
    prevResult(result, info);
    const now = performance.now();
    for (const t of timings) {
      if (t.answer === undefined && info.text === t.text.trim()) t.answer = (now - t.tChar) / 1000;
    }
  };

  // Face change per pause: sample the blended morphs every frame inside each window.
  const samples = new Map<number, { t: number; morphs: Record<string, number> }[]>();
  const sample = () => {
    const now = performance.now();
    for (const t of timings) {
      const age = (now - t.tChar) / 1000;
      if (age > WINDOW_S) continue;
      const list = samples.get(t.pause) ?? [];
      list.push({ t: age, morphs: { ...director.debug.morphs } });
      samples.set(t.pause, list);
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);

  const settle = (t: PauseTiming) => {
    const list = samples.get(t.pause) ?? [];
    if (list.length < 2) return;
    const base = list[0].morphs;
    const dist = (m: Record<string, number>) => {
      let d = 0;
      for (const k of new Set([...Object.keys(base), ...Object.keys(m)])) d += Math.abs((m[k] ?? 0) - (base[k] ?? 0));
      return d;
    };
    const d = list.map((s) => dist(s.morphs));
    const max = Math.max(...d);
    t.change = max;
    const i = d.findIndex((x) => x >= max / 2);
    if (max > 0.3 && i >= 0) t.face50 = list[i].t;
    renderReadout();
  };

  const renderReadout = () => {
    if (!opts.timing) return;
    readout.innerHTML = timings
      .map(
        (t) =>
          `${t.pause}) …${t.text.trim().slice(-8)} · 답 ${t.answer?.toFixed(2) ?? '—'}s · 표정 50% ${t.face50?.toFixed(2) ?? '—'}s` +
          (t.change !== undefined ? ` (변화 ${t.change.toFixed(2)})` : ''),
      )
      .join('<br>');
  };

  let running = false;
  const play = async () => {
    if (running) return;
    running = true;
    hint.style.display = 'none';
    timings.length = 0;
    samples.clear();
    if (judge.mock) judge.clearCache(); // same fake latency on every take
    // Restart from an empty box (the face eases back to neutral meanwhile).
    if (box.value) {
      box.value = '';
      box.dispatchEvent(new Event('input'));
      show();
      await sleep(1500);
    }
    await sleep(SCRIPT.startDelayMs);
    const step = 1000 / SCRIPT.charsPerSecond;
    const chars = [...script];
    let pause = 0;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === '|') continue;
      box.value += ch;
      box.dispatchEvent(new Event('input'));
      show();
      const next = chars[i + 1];
      if (next === '|') {
        pause++;
        const t: PauseTiming = { pause, text: box.value, tChar: performance.now() };
        timings.push(t);
        judge.judgeNow();
        setTimeout(() => settle(t), WINDOW_S * 1000 + 50);
        const last = chars.slice(i + 2).every((c) => c === '|');
        await sleep(last ? SCRIPT.holdMs : SCRIPT.pauseMs);
      } else {
        await sleep(step);
      }
    }
    if (chars.at(-1) !== '|') await sleep(SCRIPT.holdMs);
    running = false;
    console.table(timings.map(({ pause, text, answer, face50, change }) => ({ pause, text, answer, face50, change })));
  };
  // A tap (not a drag) anywhere starts or restarts.
  let downAt: { x: number; y: number } | null = null;
  tap.addEventListener('pointerdown', (ev) => (downAt = { x: ev.clientX, y: ev.clientY }));
  tap.addEventListener('pointerup', (ev) => {
    if (downAt && Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) < 12) void play();
    downAt = null;
  });
  return timings;
}
