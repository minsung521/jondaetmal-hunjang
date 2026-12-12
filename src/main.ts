// Entry point.
//   ?model=hunjang | hunjang-real | facecap   choose the face
//   ?debug                                    lil-gui panel + FPS meter (+ saved landmarks)
//                                             + stage F judge panel (raw answers, eval set)
//   ?landmarks                                landmark picking tool
//   ?mock[=429|quota|error]                   fake judge answers (no /api/judge call)
//   ?demo=ban|jon                             types a reference sentence (implies ?mock)
//   ?script=1A|1B|2A|2B|2C[&mock][&timing]    recording mode: tap to type a script (real model;
//                                             &mock = fixed keyframes, answer 0.15 s after each
//                                             pause; &gauge=0 hides the live analysis gauge)
import * as THREE from 'three';
import {
  DEFAULT_MODEL,
  ENGINE,
  FACE_PARTS,
  GAZE,
  LANDMARKS_VIEW,
  MODELS,
  MORPHS,
  EXPRESSION_DEFAULTS,
  SCRIPT,
  SCRIPTS,
  type FacePartsParams,
  type ModelExpression,
  type MorphDefs,
} from './config';
import { createStage } from './stage';
import { loadModel } from './loadModel';
import { ExpressionEngine } from './ExpressionEngine';
import { createDebugPanel, type DebugPanel } from './debugPanel';
import { LandmarkMarkers } from './LandmarkMarkers';
import { createLandmarkTool } from './landmarkTool';
import { savedLandmarks } from './landmarks';
import { FaceParts } from './face/FaceParts';
import { deepMerge, modelData } from './modelData';
import { addFacePartsFolder, type GazeControl } from './debugFaceParts';
import { MorphBuilder } from './morph/MorphBuilder';
import { addMorphFolder } from './debugMorphs';
import { HeadRig } from './head/HeadRig';
import { ExpressionDirector } from './expression/ExpressionDirector';
import { addSignalFolder } from './debugSignals';
import { shellSkinCheck } from './face/shellCheck';
import { JudgeClient, httpTransport, mockTransport } from './judge/JudgeClient';
import { SignalGate, answersToSignals, endsSentence, pullTowardSurprise } from './judge/signals';
import { createJudgeDebug } from './judge/judgeDebug';
import { setMockLatency, type MockMode } from './judge/mock';
import { DEMOS, playDemo } from './judge/demo';
import { startScriptMode } from './script/scriptMode';
import { AnalysisGauge } from './script/gauge';
import { createMessageInput } from './ui/messageInput';

const params = new URLSearchParams(location.search);
const modelKey = params.get('model') && MODELS[params.get('model')!] ? params.get('model')! : DEFAULT_MODEL;
const model = MODELS[modelKey];
const scriptId = Object.hasOwn(SCRIPTS, params.get('script') ?? '') ? params.get('script')! : null;
// Recording mode hides every panel, even if ?debug is also in the address.
const debug = params.has('debug') && !scriptId;
const landmarkMode = params.has('landmarks');
const demo = DEMOS[params.get('demo') ?? ''] ?? null;
const mockParam = params.get('mock');
const mockMode: MockMode | null =
  mockParam === null ? (demo ? 'ok' : null) : (['429', 'quota', 'error'] as const).find((m) => m === mockParam) ?? 'ok';
// &lat=<ms> fixes the fake latency; script takes default to SCRIPT.mockLatencyMs.
const mockLatency = params.has('lat') ? Number(params.get('lat')) : scriptId ? SCRIPT.mockLatencyMs : NaN;
if (mockMode && Number.isFinite(mockLatency)) setMockLatency(Math.max(0, mockLatency));
if (debug) document.body.classList.add('debug');

const hud = document.getElementById('hud')!;
const stage = createStage(document.getElementById('app')!);

function linkTo(next: Record<string, string | null>): string {
  const p = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(next)) {
    if (v === null) p.delete(k);
    else p.set(k, v);
  }
  const q = p.toString().replace(/=(?=&|$)/g, '');
  return q ? `?${q}` : location.pathname;
}

function toggleLink(param: string, on: boolean, label: string): string {
  return `<a href="${linkTo({ [param]: on ? null : '' })}">${label} ${on ? '끄기' : '켜기'}</a>`;
}

const modelLinks = Object.keys(MODELS)
  .map((k) => (k === modelKey ? `<b>${k}</b>` : `<a href="${linkTo({ model: k })}">${k}</a>`))
  .join(' · ');
const modeLinks = `${toggleLink('debug', debug, '디버그')} · ${toggleLink('landmarks', landmarkMode, '기준점 찍기')}`;
hud.innerHTML = `모델: ${modelLinks}<br>불러오는 중…`;

let engine: ExpressionEngine | null = null;
let panel: DebugPanel | null = null;
let parts: FaceParts | null = null;
let rig: HeadRig | null = null;
let director: ExpressionDirector | null = null;
let gauge: AnalysisGauge | null = null;

// Gaze: follow the pointer unless the debug panel switches to manual sliders.
const gaze: GazeControl = { followPointer: GAZE.followPointer, x: 0, y: 0 };
const pointer = { x: 0, y: 0, inside: false };
window.addEventListener('pointermove', (ev) => {
  pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(ev.clientY / window.innerHeight) * 2 + 1;
  pointer.inside = true;
});
document.documentElement.addEventListener('pointerleave', () => (pointer.inside = false));

loadModel(model.url, stage.renderer)
  .then((loaded) => {
    stage.scene.add(loaded.root);
    if (landmarkMode) stage.frame(loaded.root, LANDMARKS_VIEW.frameHeight, LANDMARKS_VIEW.frameDistance);
    else stage.frame(loaded.root, model.frameHeight, model.frameDistance);

    const saved = savedLandmarks(modelKey);

    // Stage C/D: generated morphs, eyeballs, eyelids, mouth interior and lip gap need landmarks.
    // Skipped while picking landmarks, so the painted eyes and closed lips stay clickable.
    let morphs: MorphBuilder | null = null;
    if (saved && !landmarkMode) {
      const partParams = deepMerge<FacePartsParams>(FACE_PARTS, model.faceParts, modelData('faceParts', modelKey));
      const morphDefs = deepMerge<MorphDefs>(MORPHS, modelData('morphConfig', modelKey));
      const builder = new MorphBuilder(loaded.meshes, loaded.root, saved, morphDefs, partParams.lipGap);
      morphs = builder;
      parts = new FaceParts(loaded.root, loaded.meshes, saved, partParams, {
        jawMorph: (pos) => builder.jawForPositions(pos),
      });

      // Stage E: head bone + skinning on the head mesh (robe stays put), face parts follow it.
      const mask = builder.maskData()[0];
      if (mask) {
        const plane = builder.jawNeckPlane();
        rig = new HeadRig(loaded.root, parts.pivot, saved.eyeDist, {
          mesh: mask.mesh,
          rootPositions: mask.root,
          beard: mask.beard,
          fixed: mask.fixed,
          planePoint: plane.pivot,
          planeNormal: plane.normal,
        });
        rig.followers.push(parts.head);
        parts.setSkinMesh(rig.mesh);
        const i = loaded.meshes.indexOf(mask.mesh);
        if (i >= 0) loaded.meshes[i] = rig.mesh;
        builder.replaceMesh(mask.mesh, rig.mesh);
      }
    }

    const morphMeshes = loaded.meshes.filter((m) => m.morphTargetInfluences?.length);
    if (parts) morphMeshes.push(parts.mouth);
    engine = new ExpressionEngine(morphMeshes, {
      omega: ENGINE.springOmega,
      dampingRatio: ENGINE.dampingRatio,
      outputMin: ENGINE.outputMin,
      outputMax: ENGINE.outputMax,
      maxDt: ENGINE.maxDt,
      aliases: ENGINE.aliases,
    });
    // The eyelid shells read these even if a model has no skin morph of that name.
    for (const name of ['eyeBlink', 'eyeSquint', 'eyeWide', 'eyeSmile']) engine.ensureChannel(name);
    engine.setBaseWeights(model.baseWeights);

    // Stage E: judgement signals → expression. (Spread, not deepMerge: caps are open-ended.)
    const expression: ModelExpression = {
      ...EXPRESSION_DEFAULTS,
      ...model.expression,
      caps: { ...EXPRESSION_DEFAULTS.caps, ...model.expression?.caps },
    };
    director = new ExpressionDirector(engine, expression, rig);

    // Stage F: message box → judge (debounced, cached, via /api/judge) → signals → face.
    const judge = new JudgeClient(mockMode ? mockTransport(mockMode) : httpTransport, mockMode);
    const d = director;
    judge.onTyping = (typing) => (d.typing = typing);
    // Rude- or misspelt-looking fragments mid-sentence don't count until the sentence ends
    // (SENTENCE_GATE); then a sure typo turns the face toward surprise (SPELLING_SURPRISE).
    const gate = new SignalGate();
    judge.onResult = (result, info) => {
      const atEnd = info.final || endsSentence(info.text);
      const gated = gate.apply(answersToSignals(result.answers), atEnd);
      d.setSignals(pullTowardSurprise(gated));
      gauge?.set(gated, info.text, judge.view.fromCache ? null : judge.view.rttMs);
    };
    judge.onEmpty = () => {
      gate.reset();
      d.resetSignals();
      gauge?.reset();
    };
    if (!landmarkMode) {
      const box = createMessageInput({ onInput: (text) => judge.input(text), onBlur: () => judge.blur() });
      if (debug) createJudgeDebug(judge, d);
      if (demo && !scriptId) startDemo(box, demo.text, demo.label);
      if (scriptId) {
        gaze.followPointer = false; // a tap must not pull the eyes
        stage.controls.enabled = false;
        if (params.get('gauge') !== '0') gauge = new AnalysisGauge(Boolean(mockMode));
        const timings = startScriptMode({
          id: scriptId,
          box,
          director: d,
          judge,
          stage,
          parts: parts!,
          timing: params.has('timing'),
          gauge,
        });
        (window as unknown as { hunjangScript: unknown }).hunjangScript = timings;
        (window as unknown as { hunjangGauge: unknown }).hunjangGauge = gauge;
      }
    }
    // For trying things from the browser console until Jev is connected.
    const skinMesh = rig?.mesh ?? loaded.meshes[0];
    const p = parts;
    (window as unknown as { hunjang: unknown }).hunjang = {
      director,
      judge,
      engine,
      rig,
      parts,
      stage,
      gaze,
      shellCheck: () => (p && saved ? shellSkinCheck(p.eyelids, skinMesh, saved.eyeDist) : null),
      // Measured eye openings the lids cover (degrees): overall range and per column.
      measureEyes: () => {
        if (!p) return null;
        const deg = (x: number) => +((x * 180) / Math.PI).toFixed(1);
        return p.eyelids.debugLids().map((l) => ({
          top: l.visible && deg(l.visible.top),
          bottom: l.visible && deg(l.visible.bottom),
          lateral: l.visible && +l.visible.lateral.toFixed(3),
          alpha: deg(l.halfAngle),
          columns: l.opening.xs
            .map((x, j) => [+x.toFixed(2), deg(l.opening.lo[j]), deg(l.opening.hi[j])])
            .filter((c) => !Number.isNaN(c[1])),
        }));
      },
    };

    // Landmark markers live under the model root, so stored coordinates apply directly.
    let markers: LandmarkMarkers | null = null;
    if (landmarkMode || (debug && saved)) {
      const height = new THREE.Box3().setFromObject(loaded.root).getSize(new THREE.Vector3()).y;
      const radius = height * LANDMARKS_VIEW.markerRadius;
      markers = new LandmarkMarkers(radius);
      loaded.root.add(markers);
      markers.enableOcclusion(stage.camera, stage.controls, loaded.meshes);
      if (landmarkMode) {
        createLandmarkTool(stage, loaded.root, loaded.meshes, markers, modelKey, radius);
      } else if (saved) {
        markers.setAll(saved.points);
      }
    }

    if (debug) {
      panel = createDebugPanel(engine, { markers: landmarkMode ? null : markers, landmarks: saved });
      if (morphs && parts) addMorphFolder(panel.gui, morphs, parts, engine, modelKey);
      if (parts) addFacePartsFolder(panel.gui, parts, modelKey, gaze);
      addSignalFolder(panel.gui, director);
    }

    hud.innerHTML =
      `모델: ${modelLinks}<br>` +
      `정점 ${loaded.vertexCount.toLocaleString()}개 · 모프 ${engine.channels.length}개 · ` +
      `기준점 ${saved ? '저장됨' : '없음'} · 드래그로 회전<br>` +
      modeLinks;
  })
  .catch((err) => {
    hud.textContent = `모델을 불러오지 못했어요: ${String(err)}`;
    console.error(err);
  });

const timer = new THREE.Timer();
stage.renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = timer.getDelta();
  director?.update(dt);
  gauge?.update(dt);
  engine?.update(dt);
  rig?.update(dt);
  if (parts && engine) {
    // Pointer (or manual debug) gaze, overridden by signals/typing in proportion to their weight.
    let g = { x: gaze.x, y: gaze.y };
    if (gaze.followPointer) {
      g = pointer.inside ? parts.pointerGaze(pointer.x, pointer.y, stage.camera, GAZE.pointerRange) : { x: 0, y: 0 };
    }
    if (director) {
      const w = director.gaze.weight;
      g = { x: g.x * (1 - w) + director.gaze.x, y: g.y * (1 - w) + director.gaze.y };
    }
    parts.lookAt(g.x, g.y);
    const e = engine!;
    parts.update(dt, {
      blink: e.getValue('eyeBlink'),
      squint: e.getValue('eyeSquint'),
      wide: e.getValue('eyeWide'),
      smile: e.getValue('eyeSmile'),
    });
  }
  stage.render();
  panel?.tick();
});

/** ?demo: a small bar with replay, and the first run a moment after the face is ready. */
function startDemo(box: HTMLInputElement, text: string, label: string): void {
  const bar = document.createElement('div');
  bar.className = 'demo-bar';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = `데모 다시 (${label}, mock)`;
  bar.append(button);
  document.body.append(bar);
  let stop: AbortController | null = null;
  const play = () => {
    stop?.abort();
    stop = new AbortController();
    void playDemo(box, text, stop.signal);
  };
  button.addEventListener('click', play);
  setTimeout(play, 1200);
}
