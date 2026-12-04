// ?debug folder for stage E: judgement signal sliders (they follow the stage F judge live), quick presets,
// the model's intensity knobs and a read-out of which reactions are running.
import type GUI from 'lil-gui';
import { SIGNAL_DEFAULTS, SIGNAL_RANGES, type SignalName } from './config';
import type { ExpressionDirector } from './expression/ExpressionDirector';

const LABELS: Record<SignalName, string> = {
  politeness: '공손함 (0~4)',
  confidence: '확신도',
  banmal: '반말',
  frivolous: '경박함',
  flattery: '아첨',
  wrongHonorific: '잘못된 높임',
  apjonbeop: '압존법 위반',
};

const PRESETS: { label: string; values: Partial<Record<SignalName, number>> }[] = [
  { label: '공손함 4 (흐뭇)', values: { politeness: 4 } },
  { label: '공손함 0 (노기)', values: { politeness: 0 } },
  { label: '반말 (경악→노기)', values: { banmal: 1 } },
  { label: '경박함', values: { frivolous: 1 } },
  { label: '아첨', values: { flattery: 1 } },
  { label: '잘못된 높임', values: { wrongHonorific: 1 } },
  { label: '압존법 (헛기침→도리질)', values: { apjonbeop: 1 } },
  { label: '확신 낮음', values: { confidence: 0 } },
];

export function addSignalFolder(gui: GUI, director: ExpressionDirector): void {
  const folder = gui.addFolder('판정 신호 (단계 E)');
  // Put it first: it is the main thing to test from now on.
  gui.domElement.querySelector('.lil-children')?.prepend(folder.domElement);

  folder.add(director, 'enabled').name('신호로 표정 움직이기');
  const sliders = (Object.keys(SIGNAL_DEFAULTS) as SignalName[]).map((name) => {
    const [lo, hi] = SIGNAL_RANGES[name];
    return folder.add(director.signals, name, lo, hi, hi > 1 ? 0.1 : 0.01).name(LABELS[name]).listen();
  });
  const typing = folder.add(director, 'typing').name('입력 중 (판정 전)').listen();
  const refresh = () => {
    for (const c of sliders) c.updateDisplay();
    typing.updateDisplay();
  };

  const presets = folder.addFolder('빠른 시험');
  presets.add({ go: () => (director.resetSignals(), refresh()) }, 'go').name('중립으로 (초기화)');
  for (const p of PRESETS) {
    presets
      .add(
        {
          go: () => {
            director.resetSignals();
            director.setSignals(p.values);
            refresh();
          },
        },
        'go',
      )
      .name(p.label);
  }

  const timing = folder.addFolder('시간·대기 모션');
  timing.add(director, 'timeScale', 0.05, 1, 0.05).name('느리게 보기 (시간 배율)');
  timing.add(director, 'idleBlink').name('대기: 깜빡임');
  timing.add(director, 'idleBreathing').name('대기: 숨쉬기');

  const model = folder.addFolder('이 모델의 표정 세기');
  model.add(director.expression, 'intensity', 0, 1.5, 0.01).name('표정 배율');
  model.add(director.expression, 'headIntensity', 0, 1.5, 0.01).name('고개 움직임 배율');
  const caps = { text: Object.entries(director.expression.caps).map(([k, v]) => `${k}≤${v}`).join(' ') || '없음' };
  model.add(caps, 'text').name('모프 상한').disable();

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
