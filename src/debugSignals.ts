// ?debug folder for the director: signal sliders (they follow the judge live), quick presets
// for each emotion and lecture event, the emotion blend knobs (γ, f(intensity), settle times),
// idle motions, the model's event intensity, and a read-out of what is reacting.
import type GUI from 'lil-gui';
import { EMOTIONS, SIGNAL_DEFAULTS, SIGNAL_RANGES, type Emotion, type SignalName } from './config';
import type { ExpressionDirector } from './expression/ExpressionDirector';

const EMOTION_LABELS: Record<Emotion, string> = {
  neutral: '담담 neutral',
  happy: '흐뭇 happy',
  sad: '서운 sad',
  angry: '노여움 angry',
  surprised: '놀람 surprised',
};

const LABELS: Record<SignalName, string> = {
  ...EMOTION_LABELS,
  intensity: '감정 강도 (0~4)',
  politeness: '공손함 (0~4, 표시용)',
  banmal: '반말 (이벤트)',
  apjonbeop: '압존법 위반 (이벤트)',
  wrongHonorific: '사물 존대 (이벤트)',
  spelling: '맞춤법 틀림 (이벤트)',
};

const PRESETS: { label: string; values: Partial<Record<SignalName, number>> }[] = [
  ...EMOTIONS.filter((e) => e !== 'neutral').flatMap((e) =>
    [3, 4].map((i) => ({
      label: `${EMOTION_LABELS[e]} (강도 ${i})`,
      values: { neutral: 0, [e]: 1, intensity: i } as Partial<Record<SignalName, number>>,
    })),
  ),
  { label: '반말 (경악→노기, 노여움 얼굴 위에)', values: { neutral: 0.2, angry: 0.8, intensity: 3, banmal: 1 } },
  { label: '맞춤법 (경악→어이없는 놀람)', values: { neutral: 0.2, surprised: 0.8, intensity: 3, spelling: 1 } },
  { label: '압존법 (헛기침→도리질)', values: { apjonbeop: 1 } },
  { label: '사물 존대 (갸웃)', values: { wrongHonorific: 1 } },
];

export function addSignalFolder(gui: GUI, director: ExpressionDirector): void {
  const folder = gui.addFolder('판정 신호 → 표정');
  // Put it first: it is the main thing to test from now on.
  gui.domElement.querySelector('.lil-children')?.prepend(folder.domElement);

  folder.add(director, 'enabled').name('신호로 표정 움직이기');
  for (const name of Object.keys(SIGNAL_DEFAULTS) as SignalName[]) {
    const [lo, hi] = SIGNAL_RANGES[name];
    folder.add(director.signals, name, lo, hi, hi > 1 ? 0.1 : 0.01).name(LABELS[name]).listen();
  }
  folder.add(director, 'typing').name('입력 중').listen();

  const presets = folder.addFolder('빠른 시험');
  presets.add({ go: () => director.resetSignals() }, 'go').name('중립으로 (초기화)');
  for (const p of PRESETS) {
    presets
      .add(
        {
          go: () => {
            director.resetSignals();
            director.setSignals(p.values);
          },
        },
        'go',
      )
      .name(p.label);
  }

  const blend = folder.addFolder('감정 섞기');
  blend.add(director.blend, 'gamma', 0.5, 4, 0.05).name('γ (분포 날카롭게)');
  blend.add(director.blend, 'fMin', 0, 1, 0.01).name('f(강도 0)');
  blend.add(director.blend, 'fMax', 0, 1.5, 0.01).name('f(강도 4)');
  blend.add(director.blend, 'settle', 0.05, 1.5, 0.01).name('기분 전환 시간 (초)');
  director.blend.settleFor.surprised ??= 0.15;
  blend.add(director.blend.settleFor, 'surprised', 0.05, 1, 0.01).name('놀람 전환 시간 (초)');
  blend.add(director.blend, 'intensitySettle', 0.05, 1.5, 0.01).name('강도 전환 시간 (초)');

  const timing = folder.addFolder('시간·대기 모션');
  timing.add(director, 'timeScale', 0.05, 1, 0.05).name('느리게 보기 (시간 배율)');
  timing.add(director, 'idleBlink').name('대기: 깜빡임');
  timing.add(director, 'idleBreathing').name('대기: 숨쉬기');
  timing.add(director, 'idleNoise').name('대기: 잔떨림 (눈썹·입가·고개)');

  const model = folder.addFolder('이 모델의 이벤트 세기 (감정 층에는 안 씀)');
  model.add(director.expression, 'intensity', 0, 1.5, 0.01).name('이벤트 모프 배율');
  model.add(director.expression, 'headIntensity', 0, 1.5, 0.01).name('이벤트 고개 배율');
  const caps = { text: Object.entries(director.expression.caps).map(([k, v]) => `${k}≤${v}`).join(' ') || '없음' };
  model.add(caps, 'text').name('모프 상한 (모든 층)').disable();

  const status = { active: '' };
  const activeCtrl = folder.add(status, 'active').name('지금 반응').disable();
  setInterval(() => {
    const text = director.activeRules.join(' · ') || '대기 (숨쉬기·깜빡임)';
    if (text !== status.active) {
      status.active = text;
      activeCtrl.updateDisplay();
    }
  }, 200);
}
