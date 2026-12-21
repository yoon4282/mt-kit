import { useEffect, useMemo, useState } from 'react';
import { isBuzzerless, type McAction } from '../game/reducer';
import { correctPlayerIds, describeAward } from '../game/selectors';
import { TTS_HINT_SCORES } from '../data/quiz';
import { MAX_TEAMS, MIN_TEAMS, type McView, type Mode } from '../types';
import { TeamChip, teamStyle } from './TeamChip';

const PRESETS = [10, 20, 30, 50, -10];
const ZOOM_PCT = { 1: 400, 2: 200, 3: 100 } as const;

interface Props {
  view: McView;
  send: (a: McAction) => void;
  /** 폰 화면용 세로 배치 */
  compact?: boolean;
}

/**
 * MC 컨트롤 패널 — 전광판 하단 접이식 패널과 MC 폰 리모컨이 "같은 컴포넌트"를 사용.
 * 차이는 send 뿐: 전광판은 dispatch 직접 호출, 폰은 PeerJS 로 MC_CMD 전송.
 */
export function ControlPanel({ view, send, compact }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [custom, setCustom] = useState('');

  // 모드가 바뀌면 선택 초기화 (개인 ID 와 팀 ID 가 섞이지 않게)
  useEffect(() => setSelected([]), [view.mode]);

  // 나간 참가자는 선택에서 제거
  useEffect(() => {
    if (view.mode !== 'individual') return;
    setSelected((s) => s.filter((id) => view.players.some((p) => p.id === id)));
  }, [view.players, view.mode]);

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const award = (points: number) => {
    if (!selected.length || !Number.isFinite(points) || points === 0) return;
    send({ type: 'AWARD', targetIds: selected, points });
    setSelected([]);
    setCustom('');
  };

  const setMode = (mode: Mode) => send({ type: 'SET_MODE', mode });

  // 줌인 퀴즈: 확대 단계별 권장 배점 (400% +30 → 200% +20 → 100% +10) 을 프리셋에서 강조
  // 가사 낭독 퀴즈도 같은 방식: 힌트 없음 +30 → 가수 공개 +20 → 제목 초성 +10
  const stepLive = !!view.round.question && view.round.phase !== 'ready' && view.round.phase !== 'revealed';
  const zoomLive = stepLive && view.round.kind === 'zoom';
  const ttsLive = stepLive && (view.round.kind === 'tts' || view.round.kind === 'music');
  const suggest = zoomLive ? ([30, 20, 10] as const)[view.round.zoom - 1] : ttsLive ? TTS_HINT_SCORES[view.round.ttsHint - 1] : null;

  const buzzOrder = view.buzzer.order;
  const firstBuzzer = buzzOrder[0];
  const firstBuzzTarget = useMemo(() => {
    if (!firstBuzzer) return null;
    const p = view.players.find((x) => x.id === firstBuzzer.playerId);
    if (!p) return null;
    return view.mode === 'individual' ? p.id : String(p.team);
  }, [firstBuzzer, view.players, view.mode]);

  // 몸으로 말해요: 설명자(개인전) 또는 설명자 팀(팀전) 빠른 선택
  const performerTarget = useMemo(() => {
    if (view.round.kind !== 'body') return null;
    const p = view.players.find((x) => x.id === view.round.performer);
    if (!p) return null;
    return view.mode === 'individual' ? p.id : String(p.team);
  }, [view.round.kind, view.round.performer, view.players, view.mode]);

  // O/X·4지선다: 정답자(개인전) 또는 정답자가 있는 팀(팀전)
  const correctTargets = useMemo(() => {
    // 4지선다는 정답 공개 때 스피드 순으로 자동 채점되므로 중복 부여 방지
    if (view.round.question?.input === 'choice') return [];
    const ids = correctPlayerIds(view);
    if (view.mode === 'individual') return ids.filter((id) => view.players.some((p) => p.id === id));
    return [...new Set(ids.map((id) => view.players.find((p) => p.id === id)?.team).filter(Boolean).map(String))];
  }, [view]);

  const playersSorted = useMemo(() => {
    // 버저 누른 사람을 앞으로, 그 다음 팀/입장 순
    const rank = new Map(buzzOrder.map((b, i) => [b.playerId, i]));
    return [...view.players].sort(
      (a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999) || a.team - b.team || a.joinedAt - b.joinedAt,
    );
  }, [view.players, buzzOrder]);

  return (
    <div className={`control ${compact ? 'compact' : ''}`}>
      {/* 응원 게이지를 가득 채운 팀 → 보너스 줄지 MC 가 결정 */}
      {view.cheerPending.map((teamId) => {
        const t = view.teams.find((x) => x.teamId === teamId);
        if (!t) return null;
        return (
          <section key={teamId} className="ctl-section cheer-alert" style={teamStyle(teamId)}>
            <b>📣 {t.teamName} 응원 게이지 MAX!</b>
            <small className="muted">
              보너스를 줄까요? ({view.mode === 'team' ? '팀 점수' : '그 팀 참가자 모두 개인 점수'}에 반영 · 되돌리기 가능)
            </small>
            <div className="row">
              {[5, 10, 20].map((n) => (
                <button type="button" key={n} className="btn go sm" onClick={() => send({ type: 'CHEER_BONUS', teamId, points: n })}>
                  +{n}
                </button>
              ))}
              <button type="button" className="btn ghost sm" onClick={() => send({ type: 'CHEER_BONUS', teamId, points: 0 })}>
                보너스 없이 닫기
              </button>
            </div>
          </section>
        );
      })}

      {/* ① 모드 전환 */}
      <section className="ctl-section">
        <div className="seg">
          <button type="button" className={view.mode === 'individual' ? 'on' : ''} onClick={() => setMode('individual')}>
            🙋 개인전
          </button>
          <button type="button" className={view.mode === 'team' ? 'on' : ''} onClick={() => setMode('team')}>
            👥 팀전
          </button>
        </div>
        <button type="button" className={`btn sm ${view.podium ? 'on' : ''}`} onClick={() => send({ type: 'SHOW_PODIUM', on: !view.podium })}>
          {view.podium ? '🏆 순위 발표 닫기' : `🏆 ${view.mode === 'individual' ? '개인' : '팀'} 순위 발표`}
        </button>
      </section>

      {/* 팀 수(2~8)·팀 이름 */}
      <TeamSettings view={view} send={send} />

      {/* 팀 변경 잠금: 게임 도중 이기는 팀으로 옮겨가는 것 방지 */}
      <section className="ctl-section lock-section">
        <label className="switch">
          <input type="checkbox" checked={view.teamLocked} onChange={(e) => send({ type: 'SET_TEAM_LOCK', on: e.target.checked })} />
          <span className="slider" />
          <b>{view.teamLocked ? '🔒 팀 변경 잠김' : '🔓 팀 변경 가능'}</b>
        </label>
        <small className="muted">잠그면 이미 입장한 참가자는 폰에서 팀을 바꿀 수 없어요 (새로 입장하는 사람은 가능)</small>
      </section>

      {/* 응원 타임: MC 가 허용했을 때만 참가자 폰의 [팀 응원하기] 버튼이 동작 */}
      <section className="ctl-section lock-section">
        <label className="switch">
          <input type="checkbox" checked={view.cheer.enabled} onChange={(e) => send({ type: 'SET_CHEER', on: e.target.checked })} />
          <span className="slider" />
          <b>{view.cheer.enabled ? '📣 응원 타임 진행 중' : '🔇 응원 타임 꺼짐'}</b>
        </label>
        <small className="muted">켜면 대기 화면에서 참가자들이 [팀 응원하기]를 누를 수 있어요 (퀴즈 진행 중·순위 발표 중엔 자동으로 막힘)</small>
      </section>

      {/* ② 버저 */}
      <section className="ctl-section">
        <h4>
          버저 <span className={`dot ${view.buzzer.open ? 'live' : ''}`} /> {view.buzzer.open ? '열림' : '닫힘'}
        </h4>
        {isBuzzerless(view) && <p className="buzzerless-note">👥 팀전 이어말하기는 버저 없이 진행해요 — 먼저 외친 팀을 골라 점수를 주세요</p>}
        <div className="row">
          <button type="button" className="btn go" disabled={isBuzzerless(view)} onClick={() => send({ type: 'BUZZER_OPEN' })}>
            {view.buzzer.open ? '다시 열기' : '버저 열기'}
          </button>
          <button type="button" className="btn" onClick={() => send({ type: 'BUZZER_LOCK' })} disabled={!view.buzzer.open}>
            잠금
          </button>
          <button type="button" className="btn ghost" onClick={() => send({ type: 'BUZZER_RESET' })} disabled={!buzzOrder.length}>
            순서 지우기
          </button>
        </div>
        {/* 오답 패널티: 퀴즈 종류(라운드)별로 따로 켜고 끔 */}
        <div className={`penalty-box ${view.penalty.on ? 'on' : ''}`}>
          <label className="switch">
            <input
              type="checkbox"
              checked={view.penalty.on}
              onChange={(e) => send({ type: 'SET_PENALTY', key: view.round.kind ?? 'free', patch: { on: e.target.checked } })}
            />
            <span className="slider" />
            <b>오답 패널티 {view.penalty.on ? 'ON' : 'OFF'}</b>
          </label>
          <small className="muted">{view.round.kind ? `${view.round.kindEmoji} ${view.round.kindTitle}` : '자유 버저'} 라운드에만 적용</small>
          {view.penalty.on && (
            <div className="penalty-opts">
              <div className="seg sm">
                <button type="button" className={view.penalty.type === 'points' ? 'on' : ''} onClick={() => send({ type: 'SET_PENALTY', key: view.round.kind ?? 'free', patch: { type: 'points' } })}>
                  감점
                </button>
                <button type="button" className={view.penalty.type === 'lock' ? 'on' : ''} onClick={() => send({ type: 'SET_PENALTY', key: view.round.kind ?? 'free', patch: { type: 'lock' } })}>
                  잠금
                </button>
              </div>
              <div className="stepper">
                {view.penalty.type === 'points' ? (
                  <>
                    <button type="button" className="btn ghost xs" onClick={() => send({ type: 'SET_PENALTY', key: view.round.kind ?? 'free', patch: { pointsDelta: -5 } })}>
                      −
                    </button>
                    <b>−{view.penalty.points}점</b>
                    <button type="button" className="btn ghost xs" onClick={() => send({ type: 'SET_PENALTY', key: view.round.kind ?? 'free', patch: { pointsDelta: 5 } })}>
                      +
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn ghost xs" onClick={() => send({ type: 'SET_PENALTY', key: view.round.kind ?? 'free', patch: { lockSecDelta: -1 } })}>
                      −
                    </button>
                    <b>{view.penalty.lockSec}초 잠금</b>
                    <button type="button" className="btn ghost xs" onClick={() => send({ type: 'SET_PENALTY', key: view.round.kind ?? 'free', patch: { lockSecDelta: 1 } })}>
                      +
                    </button>
                  </>
                )}
              </div>
              <small className="muted">
                {view.penalty.type === 'points'
                  ? `오답 처리하면 ${view.mode === 'team' ? '그 팀' : '그 참가자'}에게 −${view.penalty.points}점 (되돌리기 가능), 이번 문제는 참여 제외`
                  : `오답 처리하면 ${view.penalty.lockSec}초 동안 그 참가자의 버저가 잠기고, 이후 다시 도전할 수 있어요`}
              </small>
            </div>
          )}
        </div>
        {buzzOrder.length > 0 && (
          <button type="button" className="btn danger sm" onClick={() => send({ type: 'BUZZ_WRONG' })} title="1등을 제외하고 다음 사람에게 기회">
            ❌ 1등 오답 → 다음 순서
            {view.penalty.on && (view.penalty.type === 'points' ? ` (−${view.penalty.points}점)` : ` (${view.penalty.lockSec}초 잠금)`)}
          </button>
        )}
        {buzzOrder.length > 0 && (
          <ol className="buzz-mini">
            {buzzOrder.slice(0, 5).map((b, i) => {
              const p = view.players.find((x) => x.id === b.playerId);
              if (!p) return null;
              return (
                <li key={b.playerId}>
                  <b>{i + 1}</b> {p.name} <TeamChip team={p.team} />
                  {i > 0 && <small>+{((b.at - buzzOrder[0].at) / 1000).toFixed(2)}초</small>}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* ③ 점수 부여 대상 */}
      <section className="ctl-section grow">
        <h4>
          {view.mode === 'individual' ? '개인 점수 부여' : '팀 점수 부여'}
          <span className="muted"> · 대상 {selected.length}개 선택</span>
          {performerTarget && (
            <button type="button" className="link-btn" onClick={() => setSelected([performerTarget])}>
              {view.mode === 'team' ? '설명자 팀 선택' : '설명자 선택'}
            </button>
          )}
          {firstBuzzTarget && (
            <button type="button" className="link-btn" onClick={() => setSelected([firstBuzzTarget])}>
              버저 1등 선택
            </button>
          )}
          {correctTargets.length > 0 && (
            <button type="button" className="link-btn" onClick={() => setSelected(correctTargets)}>
              정답자 전원 선택({correctTargets.length})
            </button>
          )}
          {selected.length > 0 && (
            <button type="button" className="link-btn" onClick={() => setSelected([])}>
              선택 해제
            </button>
          )}
        </h4>

        {view.mode === 'team' ? (
          <div className="target-grid teams">
            {view.teams.map((t) => (
              <button
                type="button"
                key={t.teamId}
                className={`target team ${selected.includes(String(t.teamId)) ? 'sel' : ''}`}
                style={teamStyle(t.teamId)}
                onClick={() => toggle(String(t.teamId))}
              >
                <span>{t.teamName}</span>
                <b>{t.teamScore}</b>
              </button>
            ))}
          </div>
        ) : view.players.length === 0 ? (
          <p className="empty">참가자가 입장하면 여기에 표시돼요.</p>
        ) : (
          <div className="target-grid">
            {playersSorted.map((p) => (
              <button
                type="button"
                key={p.id}
                className={`target ${selected.includes(p.id) ? 'sel' : ''} ${p.online ? '' : 'offline'}`}
                style={teamStyle(p.team)}
                onClick={() => toggle(p.id)}
              >
                <span>{p.name}</span>
                <b>{p.personalScore}</b>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 참가자 관리: PIN 초기화 · 강제 추방 */}
      <details className="ctl-section manage">
        <summary>
          👥 참가자 관리 <span className="muted">({view.players.length}명 · PIN 초기화 / 추방)</span>
        </summary>
        {view.players.length === 0 && <p className="empty">참가자가 없어요.</p>}
        <ul className="manage-list">
          {[...view.players]
            .sort((a, b) => a.team - b.team || a.joinedAt - b.joinedAt)
            .map((p) => {
              const hasPin = view.pinSet.includes(p.id);
              return (
                <li key={p.id}>
                  <span className={`dot ${p.online ? 'live' : ''}`} title={p.online ? '접속 중' : '오프라인'} />
                  <span className="mname">{p.name}</span>
                  <TeamChip team={p.team} />
                  <span className="pin-state" title={hasPin ? 'PIN 설정됨' : p.isBot ? '봇' : 'PIN 없음 (초기화됨/예전 데이터)'}>
                    {p.isBot ? '🤖' : hasPin ? '🔑' : '⚪'}
                  </span>
                  <button
                    type="button"
                    className="btn ghost xs"
                    disabled={!hasPin}
                    title="PIN 을 지워요. 그 닉네임으로 들어오는 기기가 새 PIN 을 정하고 이어받을 수 있어요"
                    onClick={() => window.confirm(`${p.name} 님의 PIN 을 초기화할까요?
(다음에 이 닉네임으로 들어오는 사람이 새 PIN 을 정하고 이어받아요)`) && send({ type: 'RESET_PIN', id: p.id })}
                  >
                    PIN 초기화
                  </button>
                  <button
                    type="button"
                    className="btn danger xs"
                    onClick={() => window.confirm(`${p.name} 님을 추방할까요?
(점수가 삭제되고 같은 기기는 다시 들어올 수 없어요)`) && send({ type: 'KICK_PLAYER', id: p.id })}
                  >
                    추방
                  </button>
                </li>
              );
            })}
        </ul>
        {view.banned.length > 0 && (
          <div className="banned">
            <div className="muted small">추방된 기기</div>
            {view.banned.map((b) => (
              <div key={b.clientId} className="banned-row">
                <span>🚫 {b.name}</span>
                <button type="button" className="btn ghost xs" onClick={() => send({ type: 'UNBAN', clientId: b.clientId })}>
                  추방 해제
                </button>
              </div>
            ))}
          </div>
        )}
      </details>

      {/* ④ 배점 */}
      <section className="ctl-section">
        <div className="presets">
          {PRESETS.map((pt) => (
            <button
              type="button"
              key={pt}
              className={`btn preset ${pt < 0 ? 'minus' : ''} ${pt === suggest ? 'suggest' : ''}`}
              disabled={!selected.length}
              onClick={() => award(pt)}
            >
              {pt > 0 ? `+${pt}` : pt}
            </button>
          ))}
        </div>
        <form
          className="row custom"
          onSubmit={(e) => {
            e.preventDefault();
            award(Number(custom));
          }}
        >
          <input
            type="number"
            inputMode="numeric"
            placeholder="직접 입력 (예: 100, -5)"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
          <button type="submit" className="btn go" disabled={!selected.length || !custom || Number(custom) === 0}>
            부여
          </button>
        </form>
        {suggest !== null && zoomLive && <p className="hint">🔍 줌인 {view.round.zoom}단계({ZOOM_PCT[view.round.zoom]}%) 권장 배점: <b>+{suggest}점</b></p>}
        {suggest !== null && ttsLive && <p className="hint">💡 {view.round.kind === 'music' ? '음악' : '가사 낭독'} 힌트 {view.round.ttsHint}단계 권장 배점: <b>+{suggest}점</b></p>}
        {!selected.length && <p className="hint">위에서 {view.mode === 'individual' ? '참가자' : '팀'}를 먼저 선택하세요 (여러 명 동시 선택 가능)</p>}
        <div className="row undo-row">
          <button type="button" className="btn ghost" disabled={!view.canUndo} onClick={() => send({ type: 'UNDO' })}>
            ↩ 되돌리기
          </button>
          {view.lastAward && <span className="muted small">최근: {describeAward(view, view.lastAward)}</span>}
        </div>
      </section>
    </div>
  );
}

/** 팀 설정: 팀 수 2~8 조절 + 팀 이름 변경 (전광판 패널·MC 폰 공용) */
function TeamSettings({ view, send }: { view: McView; send: (a: McAction) => void }) {
  const count = view.teams.length;
  const change = (next: number) => {
    if (next < MIN_TEAMS || next > MAX_TEAMS || next === count) return;
    if (next < count) {
      const removed = view.teams.slice(next);
      const moving = view.players.filter((p) => p.team > next).length;
      const scored = removed.some((t) => t.teamScore !== 0);
      const msg = [
        `${removed.map((t) => t.teamName).join(', ')} 을(를) 없앨까요?`,
        moving ? `소속 참가자 ${moving}명은 인원이 적은 팀으로 자동 이동해요.` : '',
        scored ? '없어지는 팀의 팀 점수는 0점이 돼요.' : '',
      ].filter(Boolean).join('\n');
      if ((moving || scored) && !window.confirm(msg)) return;
    }
    send({ type: 'SET_TEAM_COUNT', count: next });
  };
  return (
    <details className="ctl-section team-settings">
      <summary>
        🏳️ 팀 설정 <span className="muted">({count}팀 · 팀 수·이름 변경)</span>
      </summary>
      <div className="row team-count-row">
        <span>팀 수</span>
        <button type="button" className="btn sm" disabled={count <= MIN_TEAMS} onClick={() => change(count - 1)}>
          −
        </button>
        <b className="team-count-num">{count}팀</b>
        <button type="button" className="btn sm" disabled={count >= MAX_TEAMS} onClick={() => change(count + 1)}>
          +
        </button>
        <small className="muted">
          {MIN_TEAMS}~{MAX_TEAMS}팀
        </small>
      </div>
      <div className="team-names">
        {view.teams.map((t) => (
          <label key={`${t.teamId}-${t.teamName}`} className="team-name-input" style={teamStyle(t.teamId)}>
            <span className="team-swatch" />
            <input
              defaultValue={t.teamName}
              maxLength={10}
              aria-label={`${t.teamId}번 팀 이름`}
              onBlur={(e) => e.target.value.trim() && e.target.value !== t.teamName && send({ type: 'RENAME_TEAM', teamId: t.teamId, name: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
            <small className="muted">{view.players.filter((p) => p.team === t.teamId).length}명</small>
          </label>
        ))}
      </div>
      <small className="muted">이름은 입력 후 Enter 또는 다른 곳을 누르면 저장돼요. 참가자 폰의 팀 선택 화면에도 바로 반영돼요.</small>
    </details>
  );
}
