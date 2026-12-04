// ?debug panel for stage F: what the decision model said (8 emotion bars, intensity,
// politeness and the honorific checks, with confidence), what the face is doing with it right
// now (smoothed emotion weights, f(intensity), blended morph values), latency, input tokens,
// retries, errors (incl. "daily free allowance used up"), and the evaluation-set runner.
import { EMOTIONS, JUDGE, type Emotion } from '../config';
import type { ExpressionDirector } from '../expression/ExpressionDirector';
import type { JudgeClient, JudgeView } from './JudgeClient';
import { EVAL_EXAMPLES, runEval, summarize, type EvalRow } from './evaluate';
import { weightedLevel } from './signals';
import type { JudgeAnswer, JudgeFail } from './types';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const f2 = (v: number) => v.toFixed(2);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);

const EMOTION_KO: Record<Emotion, string> = {
  neutral: '담담',
  happy: '흐뭇',
  sad: '서운',
  angry: '노여움',
  surprised: '놀람',
  fear: '당혹',
  disgust: '질색',
  contempt: '경멸',
};

const LABELS: Record<string, string> = {
  emotion: '감정 1등',
  politeness: '공손함 (0~4)',
  banmal: '반말',
  wrongHonorific: '사물 존대',
  apjonbeop: '압존법 위반',
};

function bar(p: number, max = 1, cls = ''): string {
  const w = Math.round(Math.min(1, Math.max(0, p / max)) * 100);
  return `<span class="jd-bar ${cls}"><span style="width:${w}%"></span></span>`;
}

function errorText(e: JudgeFail): string {
  const names: Record<JudgeFail['error'], string> = {
    quota: '오늘 무료 한도 소진',
    rate_limited: '요청 한도(429) — 재시도 후에도 실패',
    auth: '인증 실패 (토큰 권한·계정 ID 확인)',
    config: '서버 설정 없음',
    bad_request: '잘못된 요청',
    upstream: '모델 서버 오류',
    network: '네트워크 오류',
    timeout: '시간 초과',
  };
  return names[e.error];
}

function emotionRows(probs: Partial<Record<Emotion, number>>, top: Emotion | null): string {
  return EMOTIONS.map(
    (e) =>
      `<tr${e === top ? ' class="jd-top"' : ''}><td>${EMOTION_KO[e]} <span class="jd-dim">${e}</span></td>` +
      `<td>${bar(probs[e] ?? 0)} ${f2(probs[e] ?? 0)}</td></tr>`,
  ).join('');
}

function otherCells(a: JudgeAnswer | undefined): string {
  if (!a) return '<td>—</td><td>—</td>';
  if (a.type === 'noul') return `<td>${bar(a.noul)} ${f2(a.noul)}</td><td>—</td>`;
  const probs = Object.entries(a.probabilities ?? {})
    .map(([k, p]) => `${esc(k)}:${f2(p)}`)
    .join(' ');
  const head = a.type === 'score' ? `<b>${f2(weightedLevel(a))}</b>` : `<b>${esc(a.choice)}</b>`;
  return `<td>${head} <span class="jd-dim">${probs}</span></td><td>${f2(a.confidence)}</td>`;
}

export function createJudgeDebug(client: JudgeClient, director: ExpressionDirector): void {
  const el = document.createElement('div');
  el.className = 'judge-debug';
  el.innerHTML = `
    <div class="jd-head">
      <span>판정 · ${esc(JUDGE.model)}${client.mock ? ` <b class="jd-mock">MOCK${client.mock === 'ok' ? '' : `=${esc(client.mock)}`}</b>` : ''}</span>
      <button class="jd-fold" type="button">접기</button>
    </div>
    <div class="jd-body">
      <div class="jd-quota"></div>
      <div class="jd-status"></div>
      <div class="jd-cols">
        <div>
          <div class="jd-sub">판정한 감정</div>
          <table class="jd-emotions"><tbody></tbody></table>
          <div class="jd-intensity"></div>
        </div>
        <div>
          <div class="jd-sub">지금 얼굴 (섞인 가중치)</div>
          <table class="jd-weights"><tbody></tbody></table>
          <div class="jd-scale"></div>
        </div>
      </div>
      <div class="jd-sub">섞인 결과 모프 값</div>
      <div class="jd-morphs"></div>
      <table class="jd-answers"><thead><tr><th>질문</th><th>답 (확률)</th><th>confidence</th></tr></thead><tbody></tbody></table>
      <div class="jd-meta"></div>
      <div class="jd-eval">
        <button class="jd-eval-run" type="button">평가 세트 돌리기 (${EVAL_EXAMPLES.length}문장)</button>
        <div class="jd-eval-out"></div>
      </div>
    </div>`;
  document.body.appendChild(el);
  const $ = <T extends Element>(sel: string) => el.querySelector(sel) as T;

  const body = $<HTMLDivElement>('.jd-body');
  $<HTMLButtonElement>('.jd-fold').addEventListener('click', (ev) => {
    const hidden = body.style.display === 'none';
    body.style.display = hidden ? '' : 'none';
    (ev.target as HTMLButtonElement).textContent = hidden ? '접기' : '펴기';
  });

  const render = (v: JudgeView) => {
    const quota = $<HTMLDivElement>('.jd-quota');
    if (client.quotaActive) {
      const until = new Date(v.quotaUntil!).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
      quota.textContent = `오늘 무료 한도 소진 — ${until}(00:00 UTC)까지 요청하지 않고 마지막 신호를 유지해요.`;
      quota.style.display = '';
    } else quota.style.display = 'none';

    const status: Record<string, string> = {
      idle: '대기 — 입력창이 비어 있어요 (신호 초기화)',
      typing: `입력 중… (최대 ${JUDGE.throttleMs}ms마다·띄어쓰기/문장부호에 바로 판정)`,
      waiting: '마지막 판정 중…',
      done: v.fromCache ? '완료 (캐시 — 요청 안 함)' : '완료',
      skipped: `${JUDGE.minChars}자 미만이라 보내지 않았어요 (마지막 신호 유지)`,
      error: v.error ? `오류: ${errorText(v.error)} — 마지막 신호 유지` : '오류',
    };
    $<HTMLDivElement>('.jd-status').innerHTML =
      `<b>${esc(status[v.phase])}</b>${v.inFlight ? ' <span class="jd-dim">· 요청 중</span>' : ''}` +
      (v.phase === 'error' && v.error ? `<div class="jd-err">${esc(v.error.message)}</div>` : '') +
      (v.resultText ? `<div class="jd-dim">판정한 문장 (${v.resultText.length}자): “${esc(short(v.resultText))}”</div>` : '');

    const r = v.result;
    const emo = r?.answers.emotion;
    const probs = emo?.type === 'choice' ? (emo.probabilities as Partial<Record<Emotion, number>>) : {};
    const top = emo?.type === 'choice' ? (emo.choice as Emotion) : null;
    $<HTMLTableSectionElement>('.jd-emotions tbody').innerHTML = emotionRows(probs, top);
    const inten = r?.answers.intensity;
    $<HTMLDivElement>('.jd-intensity').innerHTML =
      inten?.type === 'score'
        ? `강도 ${bar(weightedLevel(inten), 4, 'jd-warm')} <b>${f2(weightedLevel(inten))}</b>/4 · confidence ${f2(inten.confidence)}` +
          (emo?.type === 'choice' ? ` · 감정 confidence ${f2(emo.confidence)}` : '')
        : '강도 —';

    $<HTMLTableSectionElement>('.jd-answers tbody').innerHTML = ['politeness', 'banmal', 'wrongHonorific', 'apjonbeop']
      .map((id) => `<tr><td>${esc(LABELS[id] ?? id)}</td>${otherCells(r?.answers[id])}</tr>`)
      .join('');
    $<HTMLDivElement>('.jd-meta').innerHTML = r
      ? [
          `왕복 ${v.rttMs ?? '—'} ms`,
          `서버→모델 ${r.upstreamMs} ms`,
          `입력 토큰 ${r.usage.input_tokens ?? '—'}`,
          `재시도 ${r.retries}`,
          `요청 ${v.requests} · 캐시 ${v.cacheHits}`,
          `모델 ${esc(r.model)}`,
        ].join(' · ')
      : `요청 ${v.requests} · 캐시 ${v.cacheHits}`;
  };
  client.subscribe(render);

  // What the face is doing right now (the director smooths, so this moves on its own).
  const renderFace = () => {
    const d = director.debug;
    $<HTMLTableSectionElement>('.jd-weights tbody').innerHTML = emotionRows(d.weights, d.top);
    $<HTMLDivElement>('.jd-scale').innerHTML = `강도 ${f2(d.intensity)} → f = <b>${f2(d.scale)}</b> · γ ${f2(director.blend.gamma)}`;
    const morphs = Object.entries(d.morphs).sort((a, b) => b[1] - a[1]);
    $<HTMLDivElement>('.jd-morphs').innerHTML =
      morphs
        .slice(0, 14)
        .map(([k, val]) => `<span class="jd-morph">${esc(k)} ${bar(val)} ${f2(val)}</span>`)
        .join('') || '<span class="jd-dim">—</span>';
  };
  renderFace();
  setInterval(renderFace, 200);

  // Evaluation set.
  const runBtn = $<HTMLButtonElement>('.jd-eval-run');
  const out = $<HTMLDivElement>('.jd-eval-out');
  let stopper: AbortController | null = null;
  runBtn.addEventListener('click', async () => {
    if (stopper) {
      stopper.abort();
      return;
    }
    stopper = new AbortController();
    runBtn.textContent = '중지';
    out.innerHTML = '';
    const rows = await runEval(
      client,
      (row, i, n) => {
        out.innerHTML = `<div class="jd-dim">${i + 1}/${n} — ${esc(row.example.id)}${row.result.ok ? '' : ` 실패: ${esc(errorText(row.result))}`}</div>`;
      },
      stopper.signal,
    );
    out.innerHTML = renderEval(rows, stopper.signal.aborted);
    stopper = null;
    runBtn.textContent = `평가 세트 다시 돌리기 (${EVAL_EXAMPLES.length}문장)`;
  });
}

function renderEval(rows: EvalRow[], stopped: boolean): string {
  const ok = rows.filter((r) => r.result.ok);
  const failed = rows.length - ok.length;
  const tokens = ok.map((r) => (r.result.ok ? (r.result.usage.input_tokens ?? 0) : 0));
  const total = tokens.reduce((a, b) => a + b, 0);
  const avgTokens = tokens.length ? Math.round(total / tokens.length) : 0;
  const avgRtt = ok.length ? Math.round(ok.reduce((s, r) => s + r.rttMs, 0) / ok.length) : 0;
  const perCall = (avgTokens * JUDGE.neuronsPerMInputTokens) / 1e6;
  const neurons = JUDGE.model.startsWith('@cf/') && avgTokens
    ? ` · 호출당 약 ${perCall.toFixed(2)} 뉴런 → 하루 무료 약 ${Math.floor(10000 / perCall).toLocaleString()}회`
    : '';
  const quotaHit = rows.some((r) => !r.result.ok && r.result.error === 'quota');

  const summary = summarize(rows)
    .map(
      (s) => `<tr>
        <td>${esc(LABELS[s.signal] ?? s.signal)}</td>
        <td>${s.right}/${s.total}</td>
        <td><b>${pct(s.right, s.total)}</b></td>
        <td>${s.positives !== undefined ? `${s.positivesCaught}/${s.positives}` : s.signal === 'emotion' ? '후보 안' : '범위 안'}</td>
        <td class="jd-dim">${s.misses.map(esc).join(', ') || '—'}</td>
      </tr>`,
    )
    .join('');

  const detail = rows
    .map((r) => {
      const e = r.example;
      if (!r.result.ok) return `<li>✗ <b>${esc(e.id)}</b> ${esc(e.text)} — ${esc(errorText(r.result))}</li>`;
      const marks = Object.entries(r.correct)
        .map(([k, v]) => `${v ? '' : '✗'}${esc(k)} ${k === 'emotion' ? esc(r.top ?? '—') : f2(r.signals[k as keyof typeof r.signals] ?? NaN)}`)
        .join(' · ');
      return `<li><b>${esc(e.id)}</b> ${esc(e.text)}<br><span class="jd-dim">${marks} (감정 후보 ${e.expect.emotion.join('/')}, 공손함 ${e.expect.politeness.join('~')})</span></li>`;
    })
    .join('');

  return `
    <div class="jd-dim">${rows.length}/${EVAL_EXAMPLES.length}문장${stopped ? ' (중지됨)' : ''}${failed ? ` · 응답 실패 ${failed}개(오답 처리)` : ''}
      · 평균 왕복 ${avgRtt} ms · 입력 토큰 평균 ${avgTokens} (합계 ${total})${neurons}${quotaHit ? ' · <b>오늘 무료 한도 소진으로 멈춤</b>' : ''}</div>
    <table class="jd-evaltable">
      <thead><tr><th>신호</th><th>맞춤</th><th>정답률</th><th>'예' 맞춤</th><th>틀린 예문</th></tr></thead>
      <tbody>${summary}</tbody>
    </table>
    <details><summary>예문별 결과</summary><ol class="jd-detail">${detail}</ol></details>`;
}
