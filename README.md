# 존댓말 훈장님

메시지를 쓰는 동안 공손함을 실시간으로 판정해, 3D 훈장님이 표정으로 반응하는 웹 토이프로젝트.

- 판정: Jev (TypeSafe AI)
- 얼굴: Hunyuan 3D로 만든 GLB + 코드로 만든 눈알·입 속·모프 타깃
- 화면: Vite + TypeScript + three.js

## 모델

| 주소 | 파일 | 설명 |
| --- | --- | --- |
| `?model=hunjang-real` | `public/models/hunjang-real.glb` | 실사 버전(기본, `?model` 없이 열면 이것) |
| `?model=hunjang` | `public/models/hunjang.glb` | 귀여운 버전 |
| `?model=facecap` | `public/models/facecap.glb` | 개발용 얼굴(three.js 예제, ARKit 모프 52개) |

| 주소 옵션 | 내용 |
| --- | --- |
| `?debug` | 모프 슬라이더·스프링(ω, 감쇠비), 모프 생성 조정·얼굴 부품 조정(+ JSON 복사), FPS, 저장된 기준점 표시 |
| `?landmarks` | 기준점 17개 찍기 도구. 다 찍으면 JSON 텍스트 상자 + 복사 버튼 |
| `?mock` | 판정을 가짜 답으로 대신(서버 호출 없음). `?mock=429`(재시도 2회 표시), `?mock=quota`(무료 한도 소진), `?mock=error` |

훈장님 두 모델 모두 삼각형 약 5만, 텍스처 2048px WebP(원본 4096px PNG에서 축소).

## 구조

| 파일 | 역할 |
| --- | --- |
| `src/config.ts` | 모델 목록·스프링 ω·조명 등 모든 수치 |
| `src/ExpressionEngine.ts` | ARKit 이름 → 모델 모프 별칭, 감쇠 스프링(채널별 감쇠비), 기본 가중치 |
| `src/landmarks.ts` | 기준점 이름·안내 문구·저장 파일 읽기·JSON 만들기 |
| `src/landmarkTool.ts` | `?landmarks` 찍기 도구 |
| `src/LandmarkMarkers.ts` | 기준점 구 + 이름표(가려진 이름표는 흐리게) |
| `src/face/FaceParts.ts` | 머리 그룹(피벗 = jawPivot 중점) + 눈알·입 속·입술 틈, 시선(lookAt) |
| `src/face/eyeTexture.ts` | 눈알 캔버스 텍스처(흰자·홍채·동공) |
| `src/face/mouthInterior.ts` | 입술 선을 따라 휜 입 속(안쪽 면만 그림) |
| `src/face/lipGap.ts` | 입술 선 근처 얇은 띠의 삼각형을 지워 틈 만들기 |
| `src/face/lipLine.ts` | 입술 선(입꼬리→입술 중간→입꼬리)과 위/아래 입술 가르기, 여러 곳이 공유 |
| `src/face/eyelids.ts`, `src/face/skinColor.ts` | 눈꺼풀 셸(위·아래, 눈마다), 눈 주변 텍스처에서 피부색 샘플 |
| `src/face/skinRay.ts`, `src/face/shellCheck.ts` | 눈알이 피부 밖으로 보이는 범위 재기(열마다), 셸이 피부를 뚫는지 점검 |
| `src/morph/MorphBuilder.ts`, `src/morph/meshTools.ts` | 단계 D 모프 생성: 핸들 합산, 턱 회전, 도포 고정·수염 판정, 모프 법선 |
| `src/head/HeadRig.ts` | 머리 뼈 + 스키닝(도포 고정, 수염은 머리 따라감), 고개 자세 스프링 |
| `src/expression/ExpressionDirector.ts` | 단계 E: 판정 신호 → 모프·고개·시선, 대기 모션(숨쉬기·깜빡임) |
| `src/debugSignals.ts` | `?debug` 신호 슬라이더, 빠른 시험, 느리게 보기, 모델 표정 세기 |
| `src/debugMorphs.ts` | 타깃별 세기·반경, jawOpen 설정, 점검값, morphConfig JSON |
| `src/debugFaceParts.ts`, `src/jsonBox.ts` | 얼굴 부품 디버그 폴더, JSON 텍스트 상자 + 복사 |
| `src/modelData.ts` | `src/data/<종류>.<모델키>.json` 읽기, 기본값과 합치기 |
| `src/data/` | 붙여넣은 JSON(`landmarks.<모델키>.json`, `faceParts.<모델키>.json` 등) |
| `src/loadModel.ts` | GLTFLoader + KTX2Loader(`public/libs/basis/`) + MeshoptDecoder |
| `src/stage.ts` | 렌더러·조명·카메라·OrbitControls |
| `src/debugPanel.ts` | `?debug` 패널과 FPS |
| `api/judge.ts` | 단계 F 서버 함수(Vercel). `POST /api/judge {text}` → 판정 모델의 원본 답. 질문은 config, 키는 환경변수 |
| `api/_lib/decisionModel.ts` | 판정 모델 호출 어댑터(지금은 Cloudflare Workers AI REST). 호스트를 바꿀 때 이 파일만 바꾼다 |
| `src/judge/JudgeClient.ts` | 입력 → 0.7초 쉬면 요청, 캐시, 이전 요청 취소·늦은 답 버리기, 한도 소진 시 00:00 UTC까지 멈춤 |
| `src/judge/signals.ts` | 답 → 신호(공손함 = 5단계 확률 가중 평균, 확신도 = 공손함 답의 confidence, 나머지 = '예' 확률) |
| `src/judge/judgeDebug.ts`, `src/judge/evaluate.ts` | `?debug` 판정 패널(원본 답·지연·토큰·재시도·오류), 평가 세트 실행과 신호별 정답률 표 |
| `src/judge/mock.ts` | `?mock` 가짜 답 |
| `src/ui/messageInput.ts` | 화면 아래 입력창(300자) |
| `src/data/jev-eval.json` | 평가 세트 24문장(공손·반말·압존법·사물 존대·아첨·경박 각 4)과 기대 신호 |

## 설계 메모

- `ExpressionEngine.setTarget`은 채널마다 마지막 값이 이긴다. 여러 신호가 같은 모프를 건드리면
  (단계 E 신호 매핑) 매핑 층에서 먼저 합산·0~1 자르기를 한 뒤 모프마다 한 번만 `setTarget`을 부른다.
- 스프링 감쇠비 ζ: 1이면 임계 감쇠(넘치지 않음), 1보다 작으면 살짝 넘었다 돌아온다.
  `setTarget(name, v, { dampingRatio })`로 채널별로 바꿀 수 있다(다시 바꾸기 전까지 유지, `null`이면 전역값).
- 얼굴 부품 값의 우선순위: `src/data/faceParts.<모델키>.json` > `config.ts`의 `MODELS[키].faceParts` > `FACE_PARTS`.
- 입 속은 반구 대신 입술 선(입꼬리→입술 중간→입꼬리)을 따라 휜 닫힌 주머니를 안쪽 면만 그린다.
  입술 중앙이 입꼬리보다 0.2~0.3 eyeDist 앞으로 나와 있어, 평평한 반구로는 비스듬히 볼 때 틈 너머 배경이 비쳤다.
  단계 D에서 jawOpen을 만들 때 입 속 아래쪽도 턱을 따라가게 해야 한다.
- 단계 D 고정 영역(도포·어깨): 수염 끝이 collarFront 높이 근처까지 내려오므로 높이만으로 자르지 않는다.
  collarFront보다 아래이면서 수염이 아닌 정점만 고정하고, 수염은 끝까지 턱(jawOpen)을 따라간다.
  수염 판정: 턱보다 아래 정점에서 뒤(−Z)로 광선을 쏴 앞을 향한 다른 표면(목·도포)이 있으면 '앞층',
  턱끝에서 메시 연결을 따라 앞층끼리만 번져 나간 영역 = 수염(겹친 도포 깃은 턱과 이어지지 않아 빠진다).
- jawOpen: jawPivot_R→L 축 회전. 입술 틈 안에서는 위/아래 입술을 칼같이 가르고(틈에 걸친 삼각형도 잘라 둠),
  입꼬리 밖에서는 부드럽게 섞는다. 턱끝보다 `chinMargin` 아래부터 목으로 보고 감쇠한다.
  수염은 턱 근처에선 회전, 아래로 갈수록 턱끝의 이동을 그대로 따라간다. 입 속 주머니도 같은 jawOpen 모프를 가진다.
- 눈: 눈알이 피부보다 앞에 있어 eyeBlink·eyeSquint·eyeWide는 눈꺼풀 셸이 맡고, 같은 이름의 피부 모프(볼·눈썹)는 보조.
  셸은 엔진 채널 값(`engine.getValue`)을 매 프레임 읽는다. 셸 각도는 '보이는 눈알 원의 반각'에 대한 비율이라 두 모델에 같은 값이 맞는다.
- 단계 E: 규칙은 `config.ts`의 `SIGNAL_RULES`. 같은 모프는 합산 → 0~1 자르기 → 모델별 `expression.intensity` 배율
  (eyeBlink 제외) → 모델별 `expression.caps` 상한 순서. 실사는 배율 0.75, jawOpen≤0.3, eyeWide≤0.6 등으로 눌러 둠.
  반말(경악 0.4초→노기)·압존법(헛기침→도리질)은 신호가 0.5를 넘을 때 시작하는 시퀀스.
  대기 깜빡임은 eyeBlink(빠른 채널 스프링 ω 45). Jev를 붙일 때는 `director.setSignals({...})`, `director.typing`만 넣으면 된다.
  브라우저 콘솔에서 `hunjang.director`로 바로 시험할 수 있다.
- 눈꺼풀 셸: 로드할 때 눈알이 피부 밖으로 보이는 범위를 눈알의 세로 열마다 광선으로 잰다(`skinRay.measureEyeOpening`).
  셸은 x축으로만 돌아서 꼭짓점이 늘 같은 열에 있으므로, 꼭짓점이 '그 열의 보이는 범위' 위에 있을 때만 원래 반지름이고
  그 밖(+`tuckMargin`)과 눈꼬리 너머(`lateralFit`)는 눈알보다 작게 말려 들어간다. 그래서 눈꺼풀이 어디로 움직여도
  날부터 보이는 눈알 끝까지는 빈틈없이 덮고, 피부 위로는 튀어나오지 않는다. 속눈썹 색은 `lashFit` 안에서만.
  깜빡임은 위꺼풀이 아래꺼풀 날을 `overlap`만큼 지나 완전히 닫힌다(겹치는 곳은 위꺼풀을 살짝 바깥에 둬 깜빡임 방지).
- 웃는 눈(eyeSmile): 아래꺼풀 날을 열마다 조금씩 더 돌려 가운데가 위로 볼록한 곡선으로 만든다(`smileCurve` × eyeSmile, 최대 `smileCurveMax`).
  정면을 향한 구면 셸의 날은 눈 중심보다 아래에 있으면 앞에서 볼 때 원래 ∪로 처지므로, 그걸 이길 만큼 휘어야 ∩로 보인다.
  `lowerSmile`은 날의 양끝 높이. 눈을 감는 동안 휨은 펴져서 깜빡임은 늘 같은 선에서 닫힌다.
- 셸 색: 날 쪽은 그늘(`edgeShade`, `shadeWidth`)과 속눈썹 선, 날에서 멀어지면 셸이 피부와 만나는 곳의 텍스처 색(눈의 열마다 샘플,
  눈 전체 피부색 ±`skinSampleRange` 안). 셸 법선은 앞쪽으로 눕혀(`normalFlatten`) 아래를 향한 공 밑면처럼 어둡게 보이지 않고
  주변 얼굴과 같은 밝기로 비친다.
  귀여운 버전은 칠해진 눈을 셸이 덮어야 해서 `tuckMargin 30`, 옆 말아넣기 끔.
  콘솔 `hunjang.measureEyes()`는 잰 범위(도), `hunjang.shellCheck()`는 보이는 범위 밖에서 피부를 뚫은 셸 꼭짓점 수.
- 실사 원본은 눈알·흰자가 조각+칠로 들어 있어, 우리 눈알보다 눈꼬리 쪽으로 더 길다. 3/4에서 눈을 감거나 웃을 때
  눈꼬리에 남는 흰색은 이 원본 칠이다(셸이 덮을 눈알 밖). 미간 주름도 대부분 텍스처에 칠해져 있어 browRelax(정점 이동)로는 거의 안 풀린다.
- 흐뭇함(공손함 높음): mouthSmile + mouthClose(입술 틈 봉합) + cheekSquint + eyeSmile(반달눈, 눈꺼풀 전용 채널)
  + browRelax, 고개 4° 기울임, 신호가 올라올 때 두 번 끄덕이고 멈춤. 미소 채널은 `CHANNEL_SPRINGS`로 0.5초쯤 차오름.
- 단계 F(판정): 입력창 → `JudgeClient`(멈추고 0.7초, 2자 미만·같은 문장은 요청 안 함, 새 요청이 이전 요청을 취소)
  → `/api/judge` → 어댑터 → 판정 모델. 모델은 문장만 판정하고(공손함 score 5단계 + noul 5개), 표정은 기존 `SIGNAL_RULES`가 정한다.
  429는 서버에서 0.5초·1초 두 번 재시도, Cloudflare 3036(하루 무료 10,000 뉴런 소진)은 재시도 없이 마지막 신호 유지 + 00:00 UTC까지 요청 중지.
  오류는 어떤 경우든 마지막 신호를 유지하고 `?debug`에만 보인다.
- 판정 모델은 `JUDGE.model = '@cf/cloudflare/clef-flash'`(Workers AI 자체 모델, 뉴런 과금 → 하루 무료 할당 안).
  `typesafe/jev`는 Cloudflare 문서상 서드파티 모델이라 AI Gateway 선불 크레딧(Unified Billing, 카드 결제)으로만 과금되어 무료로 쓸 수 없다.
  두 모델은 같은 질문 형식(noul/choice/score)과 같은 답 형식을 쓰므로 `JUDGE.model` 한 줄로 바꿀 수 있다(어댑터가 두 호출 방식 모두 처리).
- 이음새 정점(같은 위치, 다른 UV)은 위치로 계산하므로 같은 이동을 받는다. `?debug` → 모프 생성 → 점검에서 차이(0)를 볼 수 있다.

## 개발

```bash
npm install
npm run dev
```

판정 서버 함수(`api/judge.ts`)는 Vercel에서만 돈다. 로컬(`npm run dev`, `vite preview`)에서는 `?mock`으로 화면 흐름을 본다.
Vercel 환경변수: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`(Workers AI 권한).

작업 지시문: [docs/claude-code-prompt.md](docs/claude-code-prompt.md)
