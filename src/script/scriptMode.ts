// ?script=<id>: recording mode for the short-form demos (iPhone screen recording).
//
// Everything but the face, the gauge and the message box is hidden, laid out for a 9:16 Reels crop
// taken just below the status bar (SCRIPT.reel): face → gauge → box, clear of the caption, the
// title text and the Reels buttons. A tap anywhere starts the script (the hint goes away):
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
import type { AnalysisGauge } from './gauge';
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

/** The Reels frame (SCRIPT.reel) in CSS px: as wide as the screen, `topPx` below its top (centred if short). */
function reelFrame(): { left: number; top: number; w: number; h: number } {
  const { aspect, topPx } = SCRIPT.reel;
  const w = Math.min(window.innerWidth, (window.innerHeight - topPx) * aspect);
  return { left: (window.innerWidth - w) / 2, top: topPx, w, h: w / aspect };
}

/**
 * Lays out the recording (SCRIPT.reel, SCRIPT.frame) and refits it on resize: the camera puts the
 * eyes at (`eyesX`, `eyesAt`) of the frame with the face `width` eyeDist across it; the bubble
 * (inside the side margin, right edge at `bubbleRight`, bottom at `bubbleBottom`) and the gauge get their
 * place through CSS variables. The bubble's font is the largest that fits `fullText` in
 * `font.lines` lines; `restore` puts the bubble's current text back after that measurement.
 */
function layoutReel(stage: Stage, parts: FaceParts, bubble: HTMLElement, fullText: string, restore: () => void): void {
  const bar = bubble.closest('.msg-bar') as HTMLElement | null;
  const fit = () => {
    const f = reelFrame();
    const H = window.innerHeight;
    const { side, bubbleBottom, bubbleRight, badgeRight, gaugeGapPx, font } = SCRIPT.reel;
    const lids = parts.eyelids.debugLids();
    const a = lids[0].pivot.getWorldPosition(new THREE.Vector3());
    const b = lids[1].pivot.getWorldPosition(new THREE.Vector3());
    const ed = a.distanceTo(b);
    const eyes = a.add(b).multiplyScalar(0.5);
    const tanV = Math.tan(THREE.MathUtils.degToRad(VIEW.fov / 2));
    const pxPerEd = f.w / SCRIPT.frame.width;
    const d = (ed * H) / (2 * pxPerEd * tanV); // eyeDist spans pxPerEd px at this distance
    const pxPerUnit = pxPerEd / ed;
    const target = eyes.clone();
    target.y -= (H / 2 - (f.top + SCRIPT.frame.eyesAt * f.h)) / pxPerUnit; // eyes at eyesAt of the frame
    target.x -= (f.left + SCRIPT.frame.eyesX * f.w - window.innerWidth / 2) / pxPerUnit;
    stage.controls.target.copy(target);
    stage.camera.position.set(target.x, target.y, target.z + d);
    stage.controls.update();
    const left = f.left + f.w * side;
    const right = f.left + f.w * bubbleRight;
    const css = document.body.style;
    css.setProperty('--reel-left', `${left}px`);
    css.setProperty('--reel-badge-right', `${f.left + f.w * badgeRight}px`);
    css.setProperty('--reel-bubble-width', `${right - left}px`);
    css.setProperty('--reel-bubble-bottom', `${H - (f.top + f.h * bubbleBottom)}px`);
    // Largest font (0.5 px steps) that keeps the whole script within font.lines lines.
    bubble.textContent = `${fullText}\u00a0`;
    let px = font.maxPx;
    for (; px > font.minPx; px -= 0.5) {
      bubble.style.fontSize = `${px}px`;
      const lineH = parseFloat(getComputedStyle(bubble).lineHeight);
      if (bubble.scrollHeight <= lineH * font.lines + 1) break;
    }
    bubble.style.fontSize = `${px}px`;
    restore();
    const top = bar ? bar.getBoundingClientRect().top : H * 0.6;
    css.setProperty('--reel-bubble-top', `${top}px`);
    css.setProperty('--reel-gauge-bottom', `${H - (top - gaugeGapPx)}px`);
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
  /** Its title dot blinks while the script is typed. */
  gauge?: AnalysisGauge | null;
}): PauseTiming[] {
  const { box, director, judge } = opts;
  const script = SCRIPTS[opts.id];
  const timings: PauseTiming[] = [];
  document.body.classList.add('script-mode');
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
  layoutReel(opts.stage, opts.parts, bubble, script.replace(/\|/g, ''), show);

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
  let finalText: string | null = null;
  judge.onResult = (result, info) => {
    prevResult(result, info);
    if (finalText !== null && info.text === finalText) {
      opts.gauge?.setLive(false); // the last judgement is in: done judging
      finalText = null;
    }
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
    opts.gauge?.setLive(true);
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
        if (last) finalText = box.value.trim();
        await sleep(last ? SCRIPT.holdMs : SCRIPT.pauseMs);
      } else {
        await sleep(step);
      }
    }
    if (chars.at(-1) !== '|') await sleep(SCRIPT.holdMs);
    opts.gauge?.setLive(false);
    finalText = null;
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
