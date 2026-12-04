// ?debug panel for stage F: the decision model's raw answers (probabilities, confidence),
// latency, input tokens, retries, errors (incl. "daily free allowance used up"), and the
// evaluation-set runner with a per-signal accuracy table.
import { JUDGE } from '../config';
import type { JudgeClient, JudgeView } from './JudgeClient';
import { EVAL_EXAMPLES, runEval, summarize, type EvalRow } from './evaluate';
import { answersToSignals, weightedLevel } from './signals';
import type { JudgeAnswer, JudgeFail } from './types';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const f2 = (v: number) => v.toFixed(2);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);

const LABELS: Record<string, string> = {
  politeness: '공손함 (0~4)',
  banmal: '반말',
  wrongHonorific: '사물 존대',
  apjonbeop: '압존법 위반',
  flattery: '아첨',
  frivolous: '경박',
};

function bar(p: number): string {
  return `<span class="jd-bar"><span style="width:${Math.round(Math.min(1, Math.max(0, p)) * 100)}%"></span></span>`;
}

function answerCells(a: JudgeAnswer | undefined): string {
  if (!a) return '<td colspan="2">—</td>';
  if (a.type === 'noul') return `<td>${bar(a.noul)} ${f2(a.noul)}</td><td>—</td>`;
  const probs = Object.entries(a.probabilities ?? {})
    .map(([k, p]) => `${esc(k)}:${f2(p)}`)
    .join(' ');
  const head = a.type === 'score' ? `<b>${f2(weightedLevel(a))}</b>` : `<b>${esc(a.choice)}</b>`;
  return `<td>${head} <span class="jd-dim">${probs}</span></td><td>${f2(a.confidence)}</td>`;
}

function errorText(e: JudgeFail): string {
  if (e.error === 'quota') return '오늘 무료 한도 소진';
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

export function createJudgeDebug(client: JudgeClient): void {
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
      <table class="jd-answers"><thead><tr><th>질문</th><th>답 (확률)</th><th>confidence</th></tr></thead><tbody></tbody></table>
      <div class="jd-meta"></div>
      <div class="jd-signals"></div>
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
      typing: '입력 중… (멈추고 0.7초 뒤 판정)',
      waiting: '판정 중…',
      done: v.fromCache ? '완료 (캐시 — 요청 안 함)' : '완료',
      skipped: `${JUDGE.minChars}자 미만이라 보내지 않았어요 (마지막 신호 유지)`,
      error: v.error ? `오류: ${errorText(v.error)} — 마지막 신호 유지` : '오류',
    };
    $<HTMLDivElement>('.jd-status').innerHTML =
      `<b>${esc(status[v.phase])}</b>` +
      (v.phase === 'error' && v.error ? `<div class="jd-err">${esc(v.error.message)}</div>` : '') +
      (v.resultText ? `<div class="jd-dim">판정한 문장 (${v.resultText.length}자): “${esc(short(v.resultText))}”</div>` : '');

    const r = v.result;
    $<HTMLTableSectionElement>('.jd-answers tbody').innerHTML = Object.keys(JUDGE.questions)
      .map((id) => `<tr><td>${esc(LABELS[id] ?? id)}</td>${answerCells(r?.answers[id])}</tr>`)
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
    const s = r ? answersToSignals(r.answers) : null;
    $<HTMLDivElement>('.jd-signals').textContent = s
      ? '신호 → ' + Object.entries(s).map(([k, x]) => `${k} ${f2(x!)}`).join(' · ')
      : '';
  };
  client.subscribe(render);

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
    const rowsAll = await runEval(
      client,
      (row, i, n) => {
        out.innerHTML = `<div class="jd-dim">${i + 1}/${n} — ${esc(row.example.id)}${row.result.ok ? '' : ` 실패: ${esc(errorText(row.result))}`}</div>`;
      },
      stopper.signal,
    );
    out.innerHTML = renderEval(rowsAll, stopper.signal.aborted);
    stopper = null;
    runBtn.textContent = `평가 세트 다시 돌리기 (${EVAL_EXAMPLES.length}문장)`;
  });
}

function renderEval(rows: EvalRow[], stopped: boolean): string {
  const ok = rows.filter((r) => r.result.ok);
  const failed = rows.length - ok.length;
  const tokens = ok.reduce((s, r) => s + (r.result.ok ? (r.result.usage.input_tokens ?? 0) : 0), 0);
  const avgRtt = ok.length ? Math.round(ok.reduce((s, r) => s + r.rttMs, 0) / ok.length) : 0;
  const neurons = JUDGE.model.startsWith('@cf/') ? ` · 약 ${((tokens * JUDGE.neuronsPerMInputTokens) / 1e6).toFixed(1)} 뉴런` : '';
  const quotaHit = rows.some((r) => !r.result.ok && r.result.error === 'quota');

  const summary = summarize(rows)
    .map(
      (s) => `<tr>
        <td>${esc(LABELS[s.signal] ?? s.signal)}</td>
        <td>${s.right}/${s.total}</td>
        <td><b>${pct(s.right, s.total)}</b></td>
        <td>${s.positives !== undefined ? `${s.positivesCaught}/${s.positives}` : '범위 안'}</td>
        <td class="jd-dim">${s.misses.map(esc).join(', ') || '—'}</td>
      </tr>`,
    )
    .join('');

  const detail = rows
    .map((r) => {
      const e = r.example;
      if (!r.result.ok) return `<li>✗ <b>${esc(e.id)}</b> ${esc(e.text)} — ${esc(errorText(r.result))}</li>`;
      const marks = Object.entries(r.correct)
        .map(([k, v]) => `${v ? '' : '✗'}${esc(k)} ${f2(r.signals[k as keyof typeof r.signals] ?? NaN)}`)
        .join(' · ');
      return `<li><b>${esc(e.id)}</b> ${esc(e.text)}<br><span class="jd-dim">${marks} (공손함 기대 ${e.expect.politeness.join('~')})</span></li>`;
    })
    .join('');

  return `
    <div class="jd-dim">${rows.length}/${EVAL_EXAMPLES.length}문장${stopped ? ' (중지됨)' : ''}${failed ? ` · 응답 실패 ${failed}개(오답 처리)` : ''}
      · 평균 왕복 ${avgRtt} ms · 입력 토큰 합계 ${tokens}${neurons}${quotaHit ? ' · <b>오늘 무료 한도 소진으로 멈춤</b>' : ''}</div>
    <table class="jd-evaltable">
      <thead><tr><th>신호</th><th>맞춤</th><th>정답률</th><th>'예' 맞춤</th><th>틀린 예문</th></tr></thead>
      <tbody>${summary}</tbody>
    </table>
    <details><summary>예문별 결과</summary><ol class="jd-detail">${detail}</ol></details>`;
}
