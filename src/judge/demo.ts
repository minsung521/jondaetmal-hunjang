// ?demo=ban | ?demo=jon: types a reference sentence into the message box one character at a
// time (implies ?mock), so the whole pipeline (throttle → judge → emotion blend → face) plays
// without credentials. The mock answers for these sentences come from the keyframes below:
// for any typed prefix, the longest keyframe that the text starts with. They are hand-written
// to show the mechanism (how a reading of the sentence shifts as it is typed), not the real
// model's output.
import { SCRIPTS, scriptPrefix, type Emotion } from '../config';

export interface DemoKeyframe {
  /** Applies once the typed text starts with this. */
  upTo: string;
  emotion: Partial<Record<Emotion, number>>;
  intensity: number;
  politeness: number;
  banmal: number;
  apjonbeop?: number;
  wrongHonorific?: number;
  spelling?: number;
}

export interface Demo {
  label: string;
  text: string;
  keyframes: DemoKeyframe[];
}

const BAN = '나 사실 너에게 할말이 있어. 넌 참 좋은 친구가 별로 없지? 그렇다면 내가 너의 친구가 되진 않을거야. 바붕~';
const JON =
  '훈장님, 사실 드릴 말씀이 있습니다. 훈장님께서는 좋은 벗이 별로 없으시지요? ' +
  '그렇다면 제가 훈장님의 벗이 되지는 않겠습니다. 송구합니다.';

/** Keyframe helper: `upTo` = the sentence up to (and including) `marker`'s first occurrence. */
function at(text: string, marker: string, rest: Omit<DemoKeyframe, 'upTo'>): DemoKeyframe {
  const i = text.indexOf(marker);
  if (i < 0) throw new Error(`demo marker not found: ${marker}`);
  return { upTo: text.slice(0, i + marker.length), ...rest };
}

export const DEMOS: Record<string, Demo> = {
  ban: {
    label: '반말 버전',
    text: BAN,
    keyframes: [
      at(BAN, '나 사', { emotion: { neutral: 0.6, surprised: 0.2, angry: 0.2 }, intensity: 1, politeness: 1.2, banmal: 0.55 }),
      at(BAN, '나 사실 너', { emotion: { angry: 0.65, surprised: 0.2, neutral: 0.15 }, intensity: 2.2, politeness: 0.6, banmal: 0.85 }),
      at(BAN, '할말이', { emotion: { angry: 0.7, neutral: 0.15, surprised: 0.15 }, intensity: 2.5, politeness: 0.5, banmal: 0.9 }),
      at(BAN, '있어.', { emotion: { angry: 0.8, neutral: 0.1, surprised: 0.1 }, intensity: 2.8, politeness: 0.3, banmal: 0.95 }),
      at(BAN, '좋은', { emotion: { happy: 0.35, angry: 0.4, surprised: 0.25 }, intensity: 2, politeness: 0.4, banmal: 0.9 }),
      at(BAN, '좋은 친구가', { emotion: { happy: 0.45, angry: 0.25, surprised: 0.2, neutral: 0.1 }, intensity: 2, politeness: 0.4, banmal: 0.9 }),
      at(BAN, '별로', { emotion: { sad: 0.4, surprised: 0.25, angry: 0.25, happy: 0.1 }, intensity: 2.5, politeness: 0.4, banmal: 0.9 }),
      at(BAN, '없지?', { emotion: { sad: 0.5, angry: 0.4, surprised: 0.1 }, intensity: 3, politeness: 0.3, banmal: 0.95 }),
      at(BAN, '그렇다면 내가', { emotion: { sad: 0.35, angry: 0.3, surprised: 0.25, neutral: 0.1 }, intensity: 2.5, politeness: 0.3, banmal: 0.95 }),
      at(BAN, '너의 친구가', { emotion: { happy: 0.35, surprised: 0.3, sad: 0.2, angry: 0.15 }, intensity: 2.5, politeness: 0.3, banmal: 0.95 }),
      at(BAN, '되진', { emotion: { surprised: 0.4, sad: 0.35, angry: 0.25 }, intensity: 3, politeness: 0.3, banmal: 0.95 }),
      at(BAN, '않을거야.', { emotion: { sad: 0.5, angry: 0.5 }, intensity: 3.5, politeness: 0.2, banmal: 0.97 }),
      at(BAN, '바붕', { emotion: { angry: 0.8, sad: 0.1, surprised: 0.1 }, intensity: 3.5, politeness: 0.1, banmal: 0.97 }),
      at(BAN, '바붕~', { emotion: { angry: 0.85, surprised: 0.15 }, intensity: 3.8, politeness: 0.1, banmal: 0.97 }),
    ],
  },
  jon: {
    label: '존댓말 버전',
    text: JON,
    keyframes: [
      at(JON, '훈장님,', { emotion: { happy: 0.45, neutral: 0.45, surprised: 0.1 }, intensity: 1.5, politeness: 3.5, banmal: 0.03 }),
      at(JON, '사실 드릴', { emotion: { happy: 0.45, neutral: 0.35, surprised: 0.2 }, intensity: 1.5, politeness: 3.6, banmal: 0.03 }),
      at(JON, '있습니다.', { emotion: { happy: 0.6, neutral: 0.25, surprised: 0.15 }, intensity: 2, politeness: 3.9, banmal: 0.02 }),
      at(JON, '좋은 벗이', { emotion: { happy: 0.55, neutral: 0.25, surprised: 0.2 }, intensity: 2, politeness: 3.8, banmal: 0.02 }),
      at(JON, '별로', { emotion: { surprised: 0.35, sad: 0.3, happy: 0.2, neutral: 0.15 }, intensity: 2.2, politeness: 3.6, banmal: 0.02 }),
      at(JON, '없으시지요?', { emotion: { sad: 0.55, surprised: 0.25, angry: 0.2 }, intensity: 2.8, politeness: 3.2, banmal: 0.03 }),
      at(JON, '훈장님의 벗이', { emotion: { happy: 0.45, surprised: 0.25, sad: 0.2, neutral: 0.1 }, intensity: 2.5, politeness: 3.5, banmal: 0.02 }),
      at(JON, '되지는', { emotion: { surprised: 0.45, sad: 0.35, happy: 0.2 }, intensity: 2.8, politeness: 3.4, banmal: 0.02 }),
      at(JON, '않겠습니다.', { emotion: { sad: 0.6, angry: 0.25, surprised: 0.15 }, intensity: 3.2, politeness: 3.4, banmal: 0.02 }),
      at(JON, '송구합니다.', { emotion: { sad: 0.55, angry: 0.35, neutral: 0.1 }, intensity: 3, politeness: 3.6, banmal: 0.02 }),
    ],
  },
};

// ?script&mock: the recording takes. Fixed answers that play the intended flow of each script
// (not the real model's answers), the same on every take:
//   all      calm until the first word (교수님 / 교수님, / 실장님, / 장인어른, / 할머니,) is on
//            screen, then 흐뭇 creeps in (intensity 1 → 2) up to the character before the first pause
//   1A/1Ab  지루해… 반말 경악·노여움 → 없었습니다. 흐뭇·끄덕 → 감사합니다! 흐뭇 유지
//   1B/1Bb  싫어… 반말 경악·노여움 → 하겠습니다 흐뭇 (1Bb: → 교수님! 흐뭇 유지)
//   2A/2B/2C 흐뭇이 첫 멈춤에서 가장 커짐(끄덕) → 맞춤법 경악, 어이없는 놀람 유지
// The calm keyframe at the first character keeps every prefix off the crude string rules in
// mock.ts. At a pause the answer arrives SCRIPT.mockLatencyMs after its last character.
const S = (id: string) => SCRIPTS[id].replaceAll('|', '');
const calm = (text: string, politeness = 2.6) =>
  at(text, text[0], { emotion: { neutral: 0.82, happy: 0.1, sad: 0.04, angry: 0.04 }, intensity: 1, politeness, banmal: 0.05 });
/** 흐뭇 creeping in: happy and intensity at the first word and just before the first pause. */
const WARM = { happy: [0.2, 0.48], intensity: [1, 2] };
/**
 * One keyframe per character from the end of `first` to the character before the first pause of
 * script `id`, rising linearly. happy stays under the 흐뭇 nod's trigger (SIGNAL_RULES, 0.5), so
 * the nod waits for the first pause.
 */
function warmUp(id: string, first: string, politeness: number): DemoKeyframe[] {
  const text = S(id);
  const from = first.length;
  const to = scriptPrefix(SCRIPTS[id], 1).length - 1;
  if (!text.startsWith(first) || to <= from) throw new Error(`warm-up does not fit script ${id}`);
  const out: DemoKeyframe[] = [];
  for (let n = from; n <= to; n++) {
    const t = (n - from) / (to - from);
    const happy = WARM.happy[0] + (WARM.happy[1] - WARM.happy[0]) * t;
    out.push({
      upTo: text.slice(0, n),
      emotion: { happy, neutral: 0.94 - happy, sad: 0.02, angry: 0.02, surprised: 0.02 },
      intensity: WARM.intensity[0] + (WARM.intensity[1] - WARM.intensity[0]) * t,
      politeness,
      banmal: 0.04,
    });
  }
  return out;
}
const banmalShock: Omit<DemoKeyframe, 'upTo'> = {
  emotion: { angry: 0.88, surprised: 0.05, sad: 0.04, neutral: 0.03 },
  intensity: 3.2,
  politeness: 0.7,
  banmal: 0.93,
};
const pleased = (politeness: number, happy = 0.88): Omit<DemoKeyframe, 'upTo'> => ({
  emotion: { happy, neutral: (1 - happy) * 0.7, surprised: (1 - happy) * 0.3 },
  intensity: 3,
  politeness,
  banmal: 0.03,
});
const typoShock: Omit<DemoKeyframe, 'upTo'> = {
  emotion: { surprised: 0.9, happy: 0.05, neutral: 0.03, angry: 0.02 },
  intensity: 3,
  politeness: 3.3,
  banmal: 0.04,
  spelling: 0.93,
};
export const SCRIPT_MOCKS: Demo[] = [
  ...['1A', '1Ab'].map((id) => ({
    label: id,
    text: S(id),
    keyframes: [
      calm(S(id), 3),
      ...warmUp(id, '교수님', 3),
      at(S(id), '지루해…', banmalShock),
      at(S(id), '없었습니다.', pleased(3.6)),
      at(S(id), '감사합니다!', pleased(3.9, 0.92)),
    ],
  })),
  ...['1B', '1Bb'].map((id) => ({
    label: id,
    text: S(id),
    keyframes: [
      calm(S(id), 3),
      ...warmUp(id, '교수님,', 3),
      at(S(id), '싫어…', banmalShock),
      at(S(id), '하겠습니다', pleased(3.5)),
      ...(id === '1Bb' ? [at(S(id), '교수님!', pleased(3.9, 0.92))] : []),
    ],
  })),
  {
    label: '2A',
    text: S('2A'),
    keyframes: [calm(S('2A'), 3.2), ...warmUp('2A', '실장님,', 3.3), at(S('2A'), '덕분에', pleased(3.6)), at(S('2A'), '낳았습니다.', typoShock)],
  },
  {
    label: '2B',
    text: S('2B'),
    keyframes: [
      calm(S('2B'), 3.2),
      ...warmUp('2B', '장인어른,', 3.3),
      at(S('2B'), '배우겠습니다.', pleased(3.7)),
      at(S('2B'), '무뇌한이라서요!', typoShock),
    ],
  },
  {
    label: '2C',
    text: S('2C'),
    keyframes: [
      calm(S('2C'), 3.2),
      ...warmUp('2C', '할머니,', 3.3),
      at(S('2C'), '조심하세요!', pleased(3.7)),
      at(S('2C'), '심하대요', typoShock),
    ],
  },
];

/** The demo keyframe for a typed text (longest matching prefix), if the text is a demo prefix. */
export function demoKeyframe(text: string): DemoKeyframe | null {
  let best: DemoKeyframe | null = null;
  for (const demo of [...Object.values(DEMOS), ...SCRIPT_MOCKS]) {
    if (!demo.text.startsWith(text)) continue;
    for (const k of demo.keyframes) {
      if (text.startsWith(k.upTo) && (!best || k.upTo.length > best.upTo.length)) best = k;
    }
  }
  return best;
}

/** Milliseconds to wait after typing `ch` (a little longer after spaces and punctuation). */
export function typingDelay(ch: string): number {
  if ('.?!'.includes(ch)) return 520;
  if (ch === ',' || ch === '~') return 320;
  if (ch === ' ') return 200;
  return 120;
}

/** Types `text` into the box one character at a time (firing input events). */
export async function playDemo(input: HTMLInputElement, text: string, stop?: AbortSignal): Promise<void> {
  input.value = '';
  input.dispatchEvent(new Event('input'));
  input.focus();
  for (const ch of text) {
    if (stop?.aborted) return;
    input.value += ch;
    input.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, typingDelay(ch)));
  }
}
