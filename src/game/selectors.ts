import { QUIZ_RULES, answerText, ttsHints } from '../data/quiz';
import { findCategory, findQuestion, findType } from '../data/quizzes';
import type { GameState, McView, Player, PlayerStats, PublicView, RoundView, SpecialAward, Team } from '../types';
import { activeTeamIds, computeSpeedResult, isBuzzerless, remainingMs } from './reducer';
import { penaltyFor } from './penalty';

/** 버저가 잠긴 참가자별 남은 시간(ms) — 이미 풀린 잠금은 제외 */
function lockRemaining(state: GameState): Record<string, number> {
  const now = Date.now();
  const out: Record<string, number> = {};
  for (const [id, until] of Object.entries(state.buzzer.locks ?? {})) if (until > now) out[id] = until - now;
  return out;
}

function roundView(state: GameState): RoundView {
  const { round } = state;
  const type = findType(round.kind);
  const cat = findCategory(round.kind, round.categoryId);
  const ref = findQuestion(round.questionId);
  const q = ref?.question;
  const pos = round.asked.indexOf(round.questionId ?? '');

  let reveal: RoundView['reveal'] = null;
  if (q && round.phase === 'revealed') {
    reveal = {
      answer: answerText(q),
      correctValue: q.input === 'ox' ? q.answer : q.input === 'choice' ? String(q.answer) : undefined,
      explanation: q.explanation,
      answers: Object.fromEntries(Object.entries(round.answers).map(([id, a]) => [id, a.value])),
      speed: computeSpeedResult(state) ?? undefined,
    };
  }

  return {
    kind: round.kind,
    categoryId: round.categoryId,
    kindTitle: type?.title ?? '',
    kindEmoji: type?.emoji ?? '',
    categoryName: cat?.name ?? '',
    number: pos >= 0 ? pos + 1 : 0,
    total: cat?.questions.length ?? 0,
    phase: round.phase,
    rule: isBuzzerless(state) ? '👥 팀전 이어말하기는 버저 없이! 뒷부분을 아는 팀은 다 같이 큰 소리로 외치세요 — MC 가 먼저 들린 팀을 판정해요' : round.kind ? QUIZ_RULES[round.kind] : '',
    zoom: round.zoom ?? 1,
    tts: round.tts ?? { seq: 0, rate: 1 },
    ttsHint: round.ttsHint ?? 1,
    // 문제 공개 전(ready)에는 힌트도 비공개. 정답 공개 후에는 전부 보여 줌
    performer: round.performer && state.players[round.performer] ? round.performer : null,
    hints:
      q && q.input === 'buzzer' && (q.lyrics || q.media) && round.phase !== 'ready'
        ? ttsHints(q).slice(0, round.phase === 'revealed' ? 2 : (round.ttsHint ?? 1) - 1)
        : [],
    question: q
      ? {
          id: q.id,
          input: q.input,
          // ready 단계에선 문제 내용 비공개
          prompt: round.phase === 'ready' ? null : q.prompt,
          choices: q.input === 'choice' && round.phase !== 'ready' ? q.choices : undefined,
          isMusic: q.input === 'buzzer' && !!q.media,
          isZoom: q.input === 'buzzer' && !!q.art,
          isTts: q.input === 'buzzer' && !!q.lyrics,
          isBody: q.input === 'buzzer' && !!q.perform,
        }
      : null,
    answeredIds: Object.keys(round.answers),
    reveal,
  };
}

/** 참가자에게 보내는 공개 스냅샷 — 정답·음악 영상 ID 는 포함하지 않음 */
export function toPublicView(state: GameState, roomId: string): PublicView {
  return {
    roomId,
    mode: state.mode,
    players: Object.values(state.players).sort((a, b) => a.joinedAt - b.joinedAt),
    // 실제로 쓰는 팀(teamCount)만 내보냄 → 폰·전광판·MC 화면이 모두 자동으로 2~8팀에 맞춰짐
    teams: state.teams.filter((t) => activeTeamIds(state).includes(t.teamId)),
    buzzer: { ...state.buzzer, locks: lockRemaining(state) },
    penalty: penaltyFor(state),
    lastAward: state.history[state.history.length - 1] ?? null,
    round: roundView(state),
    timer: { durationMs: state.timer.durationMs, running: state.timer.running, remainingMs: remainingMs(state.timer) },
    podium: state.podium,
    teamLocked: !!state.teamLocked,
    cheer: {
      gauge: state.cheer?.gauge ?? {},
      bursts: state.cheer?.bursts ?? {},
      last: state.cheer?.last ?? null,
      enabled: !!state.cheer?.enabled,
    },
    awards: state.podium ? computeAwards(state) : null,
  };
}

// ───────────── 특별상 자동 선정 ─────────────

interface Tally extends PlayerStats {
  /** 기여 점수 (개인전 점수 + 팀전에서 직접 맞혀 팀에 벌어 준 점수, 패널티 포함) */
  points: number;
  /** 버저로 맞힌 문제 수 */
  buzzWins: number;
}

/** 참가자별 통계 + 점수 기록(history)에서 기여 점수·버저 정답 수 집계 (되돌리기한 점수는 자동 제외) */
export function tallyPlayers(state: GameState): Record<string, Tally> {
  const out: Record<string, Tally> = {};
  const get = (id: string) =>
    (out[id] ??= { buzz: 0, first: 0, wrong: 0, answered: 0, correct: 0, cheer: 0, ...(state.stats?.[id] as Partial<PlayerStats> | undefined), points: 0, buzzWins: 0 });
  for (const id of Object.keys(state.players)) get(id);
  const wins = new Map<string, Set<string>>();
  for (const ev of state.history) {
    if (ev.credit) for (const [id, pts] of Object.entries(ev.credit)) get(id).points += pts;
    else if (ev.mode === 'individual') for (const id of ev.targetIds) get(id).points += ev.perTarget?.[id] ?? ev.points;
    if (ev.buzzWin) {
      // 같은 문제에 점수를 여러 번 줘도 정답 1번으로
      const set = wins.get(ev.buzzWin) ?? new Set<string>();
      set.add(ev.questionId ?? ev.id);
      wins.set(ev.buzzWin, set);
    }
  }
  for (const [id, set] of wins) get(id).buzzWins = set.size;
  return out;
}

/** 순위 발표 때 보여 줄 특별상: 최고 득점 MVP · 광클 스피드상 · 최고 정답률상 · 응원단장상 · 용기상 */
export function computeAwards(state: GameState): SpecialAward[] {
  const tally = tallyPlayers(state);
  const players = Object.values(state.players);
  const awards: SpecialAward[] = [];
  const pick = (score: (t: Tally) => number, tie: (t: Tally) => number = () => 0, ok: (t: Tally) => boolean = () => true) => {
    let best: Player | null = null;
    for (const p of players) {
      const t = tally[p.id];
      if (!ok(t) || score(t) <= 0) continue;
      if (!best) best = p;
      else {
        const b = tally[best.id];
        if (score(t) > score(b) || (score(t) === score(b) && (tie(t) > tie(b) || (tie(t) === tie(b) && p.joinedAt < best.joinedAt)))) best = p;
      }
    }
    return best;
  };
  const add = (id: SpecialAward['id'], emoji: string, title: string, p: Player | null, value: (t: Tally) => string) => {
    if (p) awards.push({ id, emoji, title, playerId: p.id, name: p.name, team: p.team, value: value(tally[p.id]) });
  };

  add('mvp', '👑', '최고 득점 MVP', pick((t) => t.points, (t) => t.buzzWins + t.correct), (t) => `기여 점수 ${t.points}점`);
  add('speed', '⚡', '광클 스피드상', pick((t) => t.first, (t) => t.buzz), (t) => `버저 1등 ${t.first}회 · 총 ${t.buzz}회`);
  // 정답률: O/X·4지선다 정답 + 버저 정답 / 시도(제출 + 버저 정답 + 버저 오답). 3번 이상 도전한 사람 중에서 (없으면 1번 이상)
  const tries = (t: Tally) => t.answered + t.buzzWins + t.wrong;
  const hits = (t: Tally) => t.correct + t.buzzWins;
  const rate = (t: Tally) => (tries(t) ? hits(t) / tries(t) : 0);
  const minTries = players.some((p) => tries(tally[p.id]) >= 3) ? 3 : 1;
  add('accuracy', '🎯', '최고 정답률상', pick(rate, hits, (t) => tries(t) >= minTries), (t) => `정답률 ${Math.round(rate(t) * 100)}% (${hits(t)}/${tries(t)})`);
  add('cheer', '📣', '응원단장상', pick((t) => t.cheer), (t) => `응원 ${t.cheer}번 연타`);
  add('brave', '😅', '오답도 두렵지 않은 용기상', pick((t) => t.wrong, (t) => t.buzz), (t) => `버저 오답 ${t.wrong}회`);
  return awards;
}

/** MC 에게만 보내는 스냅샷 — 비밀 정답지 포함 */
export function toMcView(state: GameState, roomId: string): McView {
  const q = findQuestion(state.round.questionId)?.question;
  return {
    ...toPublicView(state, roomId),
    canUndo: state.history.length > 0,
    pinSet: Object.keys(state.pins ?? {}),
    banned: Object.entries(state.banned ?? {}).map(([clientId, name]) => ({ clientId, name })),
    cheerPending: state.cheer?.pending ?? [],
    shuffle: state.round.shuffle,
    used: state.round.used,
    secret: q
      ? {
          prompt: q.prompt,
          choices: q.input === 'choice' ? q.choices : undefined,
          answer: answerText(q),
          correctValue: q.input === 'ox' ? q.answer : q.input === 'choice' ? String(q.answer) : undefined,
          accept: q.input === 'buzzer' ? q.accept : undefined,
          explanation: q.explanation,
          hint: q.hint,
          hasMedia: q.input === 'buzzer' ? !!q.media : undefined,
          art: q.input === 'buzzer' ? q.art?.svg : undefined,
          artPhoto: q.input === 'buzzer' ? q.art?.photo : undefined,
          lyrics: q.input === 'buzzer' ? q.lyrics : undefined,
          answers: Object.fromEntries(Object.entries(state.round.answers).map(([id, a]) => [id, a.value])),
        }
      : null,
  };
}

/** O/X·4지선다 정답자 목록 */
export function correctPlayerIds(view: McView): string[] {
  const s = view.secret;
  if (!s?.correctValue) return [];
  return Object.entries(s.answers)
    .filter(([, v]) => v === s.correctValue)
    .map(([id]) => id);
}

export interface Ranked<T> {
  rank: number;
  item: T;
}

/** 동점자는 같은 순위 (1, 2, 2, 4 …) */
function rankBy<T>(items: T[], score: (t: T) => number, tiebreak: (a: T, b: T) => number): Ranked<T>[] {
  const sorted = [...items].sort((a, b) => score(b) - score(a) || tiebreak(a, b));
  let rank = 0;
  return sorted.map((item, i) => {
    if (i === 0 || score(item) !== score(sorted[i - 1])) rank = i + 1;
    return { rank, item };
  });
}

export const rankPlayers = (players: Player[]) =>
  rankBy(players, (p) => p.personalScore, (a, b) => a.joinedAt - b.joinedAt);

export const rankTeams = (teams: Team[]) =>
  rankBy(teams, (t) => t.teamScore, (a, b) => a.teamId - b.teamId);

export function describeAward(view: PublicView, ev: NonNullable<PublicView['lastAward']>): string {
  if (ev.perTarget) {
    const n = ev.targetIds.length;
    const top = Math.max(...Object.values(ev.perTarget));
    return `[${ev.mode === 'individual' ? '개인' : '팀'}] ⚡ 스피드 채점 ${n}${ev.mode === 'individual' ? '명' : '팀'} (1등 +${top}점)`;
  }
  const names =
    ev.mode === 'individual'
      ? ev.targetIds.map((id) => view.players.find((p) => p.id === id)?.name ?? '(나간 참가자)')
      : ev.targetIds.map((id) => view.teams.find((t) => String(t.teamId) === id)?.teamName ?? `${id}팀`);
  const shown = names.length > 3 ? `${names.slice(0, 3).join(', ')} 외 ${names.length - 3}명` : names.join(', ');
  return `[${ev.mode === 'individual' ? '개인' : '팀'}] ${shown} ${ev.points > 0 ? '+' : ''}${ev.points}점`;
}
