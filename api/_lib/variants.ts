// Candidate rewordings of judge questions, tried with GET /api/judge?probe=…&v=<key> on preview
// deployments only (the app always uses JUDGE.questions). The one that works is folded into
// src/config.ts and the rest are dropped.
import type { JudgeQuestion } from '../../src/config.js';

const BANMAL_A: JudgeQuestion = {
  type: 'noul',
  instructions:
    '지금까지 쓴 `message`의 마지막 문장이 반말 어미(해체·해라체: "~해", "~야", "~냐", "~자", "~해라", "~줘", "~어…")로 끝났나요? ' +
    '해요체("~요")나 하십시오체("~니다")로 끝나면 아니오입니다. ' +
    '마지막 문장이 아직 끝나지 않아 조사나 연결 어미(예: "덕분에", "~해서", "~는데", "~고", "~지만")로 끝났으면 아니오입니다. ' +
    '말줄임표(…) 뒤에 말이 이어져 앞말이 뒷말의 일부가 되면(예: "피곤해… 할 겨를도 없었습니다" = "피곤해할 겨를도 없었습니다") 앞말은 반말로 치지 않습니다.',
  criteria: { true: '끝난 마지막 문장이 반말 어미로 끝났다', false: '마지막 문장이 존댓말로 끝났거나 아직 끝나지 않았다' },
};

const BANMAL_C: JudgeQuestion = {
  type: 'noul',
  instructions:
    '지금까지 쓴 `message`의 마지막 문장이 반말 어미(해체·해라체: "~해", "~야", "~냐", "~자", "~해라", "~줘", "~어…")로 끝났나요? ' +
    '해요체("~요")나 하십시오체("~니다")로 끝나면 아니오입니다. ' +
    '마지막 문장이 아직 끝나지 않아 조사나 연결 어미(예: "덕분에", "~해서", "~는데", "~고", "~지만")로 끝났으면 아니오입니다.',
  criteria: { true: '마지막 문장이 반말 어미로 끝났다', false: '마지막 문장이 존댓말로 끝났거나 아직 끝나지 않았다' },
};

const BANMAL_E: JudgeQuestion = {
  type: 'noul',
  instructions:
    '지금까지 쓴 `message`의 마지막 문장 끝이 반말(해체·해라체: "~해", "~야", "~냐", "~자", "~해라", "~줘")인가요? ' +
    '반말 어미 뒤에 말줄임표가 붙어도("싫어…", "피곤해…") 반말입니다. ' +
    '해요체("~요")나 하십시오체("~니다")로 끝나면 아니오입니다. ' +
    '조사나 연결 어미(예: "덕분에", "~해서", "~는데", "~하고")로 끝나 문장이 아직 이어지는 중이면 아니오입니다.',
  criteria: { true: '마지막 문장 끝이 반말이다', false: '마지막 문장 끝이 존댓말이거나 문장이 아직 안 끝났다' },
};

const EMOTION_CRITERIA = {
  neutral: '담담함: 특별한 감정이 들지 않는 평범한 내용',
  happy: '흐뭇함: 윗사람에게 공손하고 예의 바르거나 따뜻하고 기특한 말',
  sad: '서운함: 윗사람에게 정 없이 굴거나 섭섭하게 하는 말',
  angry: '노여움: 윗사람에게 반말·무례·불평을 하는 버릇없는 말',
  surprised: '놀람: 뜻밖의 말, 맞춤법이 틀려 엉뚱한 뜻이 된 말',
};

const EMOTION_A: JudgeQuestion = {
  type: 'choice',
  instructions:
    '윗사람(교수님·실장님·장인어른·할머니 등)에게 보낼 이 메시지를 옆에서 본 엄한 서당 훈장님의 감정은 무엇인가요? ' +
    '윗사람에게 반말을 하거나 무례하면 angry, 공손하고 따뜻하면 happy, 맞춤법이 틀려 뜻이 엉뚱하게 바뀌었으면 surprised로 판단하세요. ' +
    '마지막 글자까지 다 읽은 뒤의 뜻으로 판단하세요. 앞말이 반말·불평처럼 보여도 말줄임표(…) 뒤에 이어진 말과 합쳐져 칭찬이나 감사로 뒤집히면 ' +
    '(예: "피곤해… 할 겨를도 없이 즐거웠습니다", "별로… 라고 하는 사람이 이해가 안 됩니다") 버릇없는 말이 아니라 기특한 말이니 happy입니다.',
  criteria: EMOTION_CRITERIA,
};

const EMOTION_B: JudgeQuestion = {
  type: 'choice',
  instructions:
    '윗사람(교수님·실장님·장인어른·할머니 등)에게 보낼 이 메시지를 옆에서 본 엄한 서당 훈장님의 감정은 무엇인가요? ' +
    '판단은 메시지의 마지막 문장을 기준으로 하세요. 마지막 문장이 존댓말로 끝나고 윗사람을 칭찬하거나 고마워하면, ' +
    '앞에서 반말처럼 보였던 말이 있어도(말줄임표 뒤에서 뜻이 뒤집히는 농담) happy입니다. ' +
    '마지막 문장이 반말이거나 무례하면 angry, 맞춤법이 틀려 뜻이 엉뚱하게 바뀌었으면 surprised입니다.',
  criteria: EMOTION_CRITERIA,
};

export const JUDGE_VARIANTS: Record<string, Record<string, JudgeQuestion>> = {
  a: { banmal: BANMAL_A, emotion: EMOTION_A },
  b: { banmal: BANMAL_A, emotion: EMOTION_B },
  ban: { banmal: BANMAL_A },
  c: { banmal: BANMAL_C },
  d: { banmal: BANMAL_C, emotion: EMOTION_B },
  e: { banmal: BANMAL_E },
  f: { banmal: BANMAL_E, emotion: EMOTION_B },
};
