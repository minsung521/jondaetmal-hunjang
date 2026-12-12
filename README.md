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
| `?demo=ban` / `?demo=jon` | 레퍼런스 문장(반말 / 존댓말)을 한 글자씩 쳐서 재생(자동으로 mock). 위쪽 버튼으로 다시 |
| `?script=1A` (1A·1B·2A·2B·2C, 제안안 1Ab·1Bb) | 촬영용. 화면을 탭하면 `SCRIPTS[id]`를 실제 모델로 판정하며 초당 6자로 자동 입력, `\|`에서 0.9초 멈춤, 끝나면 2초 유지. 디버그·HUD·버튼 숨김, 얼굴을 세로 화면에 맞춤. 배치는 상태 막대 바로 아래부터 자른 릴스 9:16(402×874면 y 59~774px) 기준 안전 영역 안: 좌우 10%·위 18%(상단 문구)·아래 20%(캡션·계정 이름)를 피해, 위에서부터 얼굴(원래보다 25% 작게, 모자 꼭대기는 위 18% 안까지 올라감) → 게이지(왼쪽, 배지는 그 오른쪽, 화면 폭 74.5%(좋아요 버튼) 안에서 줄바꿈) → 말풍선(아래 끝이 9:16의 76%, 좌우는 이전과 같은 10%~85%, 대본 전체가 두 줄에 들어가게 글자 크기를 17px에서 13px까지 자동으로 줄임)(`SCRIPT.reel`, `SCRIPT.frame`). "탭하면 시작" 안내는 빈 말풍선 안에 있다가 탭하면 사라짐. 끝난 뒤 다시 탭하면 처음부터 |
| `?script=1A&mock` | **촬영용 고정 흐름.** 실제 판정 대신 의도한 흐름의 키프레임 답(`SCRIPT_MOCKS`)으로 재생. 값은 멈춤 지점에서만 바뀌고, 멈춤 지점 글자가 찍힌 뒤 0.15초(`SCRIPT.mockLatencyMs`)에 답이 온다(매 테이크 같음). `&lat=300`이면 300ms로 |
| `?script=1A&gauge=0` | 실시간 분석 게이지 숨김(기본은 보임). 게이지는 판정이 올 때(틱, 입력 중 약 0.35초마다)만 숫자가 바뀜: 감정 4개 %를 소수 한 자리로(숨은 중립과 합쳐 100.0%), 공손함 0~4, 아래 "응답 ○○ms", 입력 중 제목 옆 점 깜빡임, 배지에 확률. `&mock`이면 키프레임 값 + 틱마다 ±1~3%p 흔들림과 150~450ms 응답 시간, 없으면 실제 값과 실제 왕복 시간 |
| `?script=1A&timing` | 멈춤 지점마다 '글자 → 답 도착', '글자 → 표정 절반 변화' 시간을 화면 구석에 표시(콘솔 `hunjangScript`에도) |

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
| `src/judge/JudgeClient.ts` | 입력 중 스로틀(350ms·띄어쓰기/문장부호 즉시·멈추면 250ms 뒤 마지막), 캐시, 요청 하나씩·취소·늦은 답 버리기, 한도 소진 시 00:00 UTC까지 멈춤 |
| `src/judge/signals.ts` | 답 → 신호(감정 5개 = choice 확률, 강도·공손함 = 5단계 확률 가중 평균, 반말·압존법·사물 존대·맞춤법 = '예' 확률) |
| `src/judge/demo.ts` | `?demo=ban\|jon` 레퍼런스 문장 한 글자씩 치기, `?script…&mock`용 키프레임 답(`SCRIPT_MOCKS`) |
| `src/script/scriptMode.ts` | `?script` 촬영 모드: 탭 시작, 자동 입력, 멈춤(그 자리에서 최종 판정), 화면 맞춤, 반응 시간 재기 |
| `src/script/gauge.ts` | `?script` 실시간 분석 게이지: 감정 막대 4개(%), 공손함 0~4, 응답 시간, 판정 중 점, 확률 붙은 반말·맞춤법 배지(`GAUGE`) |
| `src/script/gaugeTick.ts` | 게이지 틱 하나가 보여 줄 숫자: 흔들림(확신 클수록 작게), 중립 포함 100% 맞추기, 가짜 응답 시간(`GAUGE.tick`) |
| `src/judge/judgeDebug.ts`, `src/judge/evaluate.ts` | `?debug` 판정 패널(원본 답·지연·토큰·재시도·오류), 평가 세트 실행과 신호별 정답률 표 |
| `src/judge/mock.ts` | `?mock` 가짜 답 |
| `src/ui/messageInput.ts` | 화면 아래 입력창(300자) |
| `src/data/jev-eval.json` | 평가 세트 28문장(공손·반말·압존법·사물 존대·아첨·경박·맞춤법 각 4)과 기대 신호 |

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
- 표정은 층으로 쌓는다(`ExpressionDirector`).
  1. 감정 층(기본 얼굴): 판정의 감정 5개(neutral·흐뭇·서운·노여움·놀람) 확률 p를 p^γ로 날카롭게 해 다시 합 1로 맞추고(`EMOTION_BLEND.gamma` 1.5),
     감정마다 따로 스프링으로 부드럽게(기분 0.4초, 놀람 0.15초) 한 가중치로 `EMOTION_POSES`(모프 + 고개 + 시선)를 섞은 뒤
     f(강도) = 0.25 → 1.0(강도 0 → 4)을 곱한다. 자세 값은 실사 기준 절대값이라 모델의 `expression.intensity`·`headIntensity`는 안 쓴다.
  2. 훈계 층(이벤트): `SIGNAL_RULES`의 시퀀스(반말 경악→노기+부들부들, 맞춤법 경악→어이없는 놀람, 압존법 헛기침→도리질,
     사물 존대 갸웃, happy가 0.5를 넘을 때 천천히 끄덕, angry가 0.5를 넘을 때 짧게 부들부들)가
     감정 얼굴 위에 더해진다. 이 층에는 모델별 `expression.intensity`·`headIntensity`가 곱해진다.
     경악은 고개를 뒤로 확 젖히는 `snap`(덜 감쇠된 스프링의 계단 응답이라 살짝 넘쳤다 돌아옴)이고,
     그 단계 동안만 `caps`로 jawOpen·eyeWide 상한을 올린다. eyeWide·눈썹 올림·jawOpen 채널은 감쇠비 0.45로 살짝 넘친다.
  3. 살아 있는 느낌: 1등 감정이 바뀌는 순간 0.15초 튀기(`EMOTION_POP`), 눈썹·입가·고개 잔떨림(`IDLE_NOISE`), 숨쉬기, 깜빡임.
  모든 기여는 엔진 채널 단위로 합산한다(`mouthSmile`과 `mouthSmileLeft`가 서로 덮어쓰지 않게) → 0~1 자르기 → 모델별 `expression.caps` 상한
  (섬뜩함 방지, 모든 층). 채널 스프링은 빠르게(ω 30) 두고 감정 전환 시간은 디렉터의 가중치 스프링이 정한다.
  브라우저 콘솔 `hunjang.director`, `?debug`의 '판정 신호 → 표정' 폴더(감정 슬라이더·프리셋·γ·f·전환 시간)로 바로 시험할 수 있다.
- 한쪽만 움직이는 모프(`mouthSmileLeft/Right`, `mouthFrownLeft/Right`, `browOuterUpLeft/Right`)는 왼쪽 핸들을 쓰고 오른쪽은
  `rightSide()`로 거울상. 묶음 이름(`mouthSmile`)으로 요청하면 엔진 별칭이 양쪽에 보낸다.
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
- 흐뭇(happy): mouthSmile + mouthClose(입술 틈 봉합) + cheekSquint + eyeSmile(반달눈, 눈꺼풀 전용 채널) + browRelax, 고개 기울임.
- 단계 F(판정): 입력창 → `JudgeClient` → `/api/judge` → 어댑터 → 판정 모델. 입력 중에는 최대 350ms마다,
  띄어쓰기·문장부호에서는 바로, 멈추면 250ms 뒤 마지막 판정. 요청은 한 번에 하나만 나가고, 그동안 바뀐 문장은 답이 오는 즉시 이어서 보낸다
  (모델이 350ms보다 느려도 입력 중 반응이 끊기지 않게). 마지막 판정과 입력창 비우기는 나가 있는 요청을 취소하고 그 답은 버린다.
  2자 미만·같은 문장(캐시)은 요청 안 함. 입력 중 시선은 아래로 30%만.
  상황: 윗사람(교수님·실장님·장인어른·할머니 등)에게 보내는 카톡을 옆에서 본 엄한 서당 훈장님.
  질문: 감정 choice 5개 + 강도 score 5단계 + 공손함 score 5단계 + 반말·압존법·사물 존대·맞춤법 noul.
  맞춤법(낫다/낳다, 문외한/무뇌한, 꽃샘추위/곱셈추위 등)이 0.5를 넘으면 경악 후 노여움이 아니라 어이없는 놀람으로 남는다.
  429는 서버에서 0.5초·1초 두 번 재시도, Cloudflare 3036(하루 무료 10,000 뉴런 소진)은 재시도 없이 마지막 신호 유지 + 00:00 UTC까지 요청 중지.
  오류는 어떤 경우든 마지막 신호를 유지하고 `?debug`에만 보인다.
- 입력 중 조각은 무례·오타처럼 보이기 쉽다("실장님, 걱정해" → "걱정해 주신", "장인어" → "장인어른").
  그래서 반말·노여움·맞춤법 신호는 문장이 끝났을 때(. ! ? … ~로 끝나거나 입력이 멈춘 마지막 판정)만 올라가고,
  내려가는 건 언제든 된다(`SENTENCE_GATE`, `SignalGate`). 눌린 감정 확률은 다른 감정에 비율대로 나눈다.
  확실한 오타(맞춤법 0.5 초과)는 감정을 놀람 쪽으로 당긴다(`SPELLING_SURPRISE`, 게이트 뒤에 적용): 모델이 공손한 문장이라 happy로 답해도
  얼굴은 어이없는 놀람이 된다. 문장 끝 글자(. ! ? … ~)는 나가 있던 이전 조각 요청을 취소하고 바로 판정한다.
- 촬영(`?script…&mock`)은 실제 판정이 아니라 의도한 흐름의 고정 키프레임으로 재생한다: 첫 단어(교수님 / 실장님, / 장인어른, / 할머니,)가
  찍히면 첫 멈춤 직전까지 흐뭇이 스멀스멀 차오르고(흐뭇 0.2→0.48, 강도 1→2, 끄덕 기준 0.5 아래라 끄덕은 아직 안 함), 1A·1B는
  "지루해…"/"싫어…"에서 반말 경악·노여움으로 꺾였다가 흐뭇(1A는 끄덕), 2A·2B·2C는 첫 멈춤에서 흐뭇이 가장 커졌다가(끄덕) 맞춤법 경악 후
  어이없는 놀람 유지. 멈춤 지점에서 바로 최종 판정을 보내고(`judgeNow`), 테이크마다 캐시를 비워
  반응 지연이 늘 0.15초다. 게이지는 게이트를 거친 판정값(mock이면 키프레임 값 그대로)을 얼굴과 같은 스프링(`EMOTION_BLEND`)으로 따라가고,
  배지는 경악 규칙의 trigger에서 튀어나와 release 아래에서 사라진다. 틀린 단어는 `GAUGE.typoWords`에서 찾는다.
- 서버 함수는 서울(`vercel.json` `regions: ["icn1"]`, Hobby는 지역 하나를 고를 수 있음). 함수→모델 지연 중앙값 0.26초(iad1 0.35초).
- 판정 모델은 `JUDGE.model = '@cf/cloudflare/clef-flash'`(Workers AI 자체 모델, 뉴런 과금 → 하루 무료 할당 안).
  `typesafe/jev`는 Cloudflare 문서상 서드파티 모델이라 AI Gateway 선불 크레딧(Unified Billing, 카드 결제)으로만 과금되어 무료로 쓸 수 없다.
  두 모델은 같은 질문 형식(noul/choice/score)과 같은 답 형식을 쓰므로 `JUDGE.model` 한 줄로 바꿀 수 있다(어댑터가 두 호출 방식 모두 처리).
- 호출량 측정: 미리보기 배포에서만 `GET /api/judge?probe=short|ban|jon|max`가 `JUDGE.probes`의 고정 문장 하나를 실제로 판정해
  입력 토큰(`usage.input_tokens`)을 돌려준다(프로덕션에서는 405). `?probe=script:1A:2`는 스크립트 1A의 두 번째 멈춤 지점까지의 문장을 판정한다.
  `?probe=points:<id>`(멈춤 지점마다), `?probe=trace:<id>`(한 음절씩 친 모든 중간 문장), `?probe=say|points|trace&t=<문장>`,
  `?probe=eval`(평가 세트 28문장)은 짧은 행으로 돌려준다. `&v=<키>`는 `api/_lib/variants.ts`의 질문 문구 후보로 묻는다(앱은 그대로).
- 이음새 정점(같은 위치, 다른 UV)은 위치로 계산하므로 같은 이동을 받는다. `?debug` → 모프 생성 → 점검에서 차이(0)를 볼 수 있다.

## 개발

```bash
npm install
npm run dev
```

판정 서버 함수(`api/judge.ts`)는 Vercel에서만 돈다. 로컬(`npm run dev`, `vite preview`)에서는 `?mock`으로 화면 흐름을 본다.
Vercel 환경변수: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`(Workers AI 권한).

작업 지시문: [docs/claude-code-prompt.md](docs/claude-code-prompt.md)
