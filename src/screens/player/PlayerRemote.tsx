import { useEffect, useMemo, useRef, useState } from 'react';
import { useClient, statusText } from '../../net/useClient';
import { clearIdentity, getIdentity } from '../../net/clientPeer';
import { clearSession, loadSession, saveSession, touchSession } from '../../lib/session';
import { useWakeLock } from '../../lib/useWakeLock';
import { useScoreToast } from './useScoreToast';
import { penaltyText } from '../../game/penalty';
import { isBuzzerless } from '../../game/reducer';
import { uid } from '../../lib/ids';
import { rankPlayers, rankTeams } from '../../game/selectors';
import { TEAM_COLORS, TEAM_IDS, type Player, type PublicView, type TeamId } from '../../types';
import type { ClientMsg } from '../../net/protocol';
import { teamStyle } from '../../components/TeamChip';
import { TimerRing } from '../../components/TimerRing';

interface Profile {
  name: string;
  team: TeamId;
  /** 처음 입장할 때 정한 4자리 PIN (다른 기기·재입장 시 본인 확인) */
  pin?: string;
}

/** 입장 요청의 목적: 저장된 정보로 자동 입장 / 새 입장 / 입장 후 닉네임·팀 수정 */
type JoinKind = 'auto' | 'new' | 'edit';
const randomPin = () => String(Math.floor(1000 + Math.random() * 9000));

const CHOICE_COLORS = ['#ff5d73', '#4dabff', '#ffc94d', '#4ee0a1'];
const BOT_NAMES = ['P2P봇', '원격봇', '탭봇', '테스트봇', '로봇군', '자동봇'];

/**
 * 참가자 리모컨 (?room=방ID)
 * bot=true (?room=방ID&bot=1): 실제 PeerJS 로 접속해 자동으로 입장·버저·답 제출하는 테스트 봇
 */
export function PlayerRemote({ room, bot = false }: { room: string; bot?: boolean }) {
  // 봇은 탭마다 다른 참가자가 되도록 저장하지 않는 임시 신원 사용
  const identity = useMemo(() => (bot ? { clientId: `p-bot-${uid()}`, secret: uid() + uid() } : getIdentity()), [bot]);
  // 전광판이 알려주는 내 참가자 ID (다른 폰/브라우저에서 같은 닉네임·PIN 으로 재입장하면 기존 참가자를 이어받음)
  const [you, setYou] = useState<string | null>(null);
  const myId = you ?? identity.clientId;
  const [view, setView] = useState<PublicView | null>(null);
  /** 몸으로 말해요 제시어 (내가 설명자일 때만 전광판이 보내 줌) */
  const [word, setWord] = useState<string | null>(null);
  // 저장된 입장 정보(방 코드·닉네임·팀·PIN) — 있으면 입력 폼 없이 자동 복귀
  const [profile, setProfile] = useState<Profile | null>(() => {
    if (bot) {
      return { name: `${BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]}${Math.floor(Math.random() * 90 + 10)}`, team: TEAM_IDS[Math.floor(Math.random() * 4)], pin: randomPin() };
    }
    const saved = loadSession(room);
    return saved ? { name: saved.name, team: saved.team, pin: saved.pin } : null;
  });
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const [editing, setEditing] = useState<null | 'name' | 'team'>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [kicked, setKicked] = useState(false);
  const [pressedRound, setPressedRound] = useState(-1);
  const [myAnswer, setMyAnswer] = useState<{ qid: string; value: string } | null>(null);
  /** 버저/정답을 누른 순간 화면 테두리를 번쩍이게 하는 신호 (값이 바뀔 때마다 애니메이션 재생) */
  const [flashKey, setFlashKey] = useState(0);
  /** 정답 제출을 보내고 전광판 응답을 기다리는 중 (이 동안 버튼 잠금 → 느린 와이파이에서 중복 클릭 방지) */
  const [sending, setSending] = useState<{ value: string; viewAt: PublicView | null } | null>(null);
  // 같은 순간에 여러 번 눌려도(React 가 다시 그리기 전) 한 번만 보내도록 즉시 잠그는 장치
  const buzzedRound = useRef(-1);
  const submitLock = useRef(false);
  /** 전광판에 보낸 JOIN 요청의 결과를 기다리는 중 (결과가 오면 저장/오류 처리) */
  const pending = useRef<{ kind: JoinKind; profile: Profile } | null>(null);

  const { status, send } = useClient(
    room,
    'player',
    undefined,
    (m) => {
      if (m.type === 'WELCOME') {
        // 재접속 시 저장된 정보로 자동 입장
        const saved = profileRef.current;
        if (saved) requestJoin('auto', saved);
      } else if (m.type === 'STATE') {
        setView(m.view);
        setWord(m.word ?? null);
        if (m.you) setYou(m.you);
      } else if (m.type === 'JOIN_RESULT') {
        const pend = pending.current;
        pending.current = null;
        if (m.ok) {
          setJoinError(null);
          setEditing(null);
          if (pend) setProfile(pend.profile);
          return;
        }
        setJoinError(m.reason ?? '입장할 수 없어요.');
        if (m.code === 'kicked') {
          setKicked(true);
          clearSession(room);
          setProfile(null);
        } else if (pend && pend.kind !== 'edit') {
          // 저장된 정보가 더 이상 맞지 않음(PIN·닉네임 변경 등) → 저장 정보를 지우고 새 입장 화면으로
          clearSession(room);
          setProfile(null);
        }
      } else if (m.type === 'KICKED') {
        setKicked(true);
        clearSession(room);
        setProfile(null);
      }
    },
    identity,
  );

  function requestJoin(kind: JoinKind, p: Profile) {
    pending.current = { kind, profile: p };
    send({ type: 'JOIN', name: p.name, team: p.team, pin: p.pin });
  }

  const me = view?.players.find((p) => p.id === myId);
  const teamLocked = !!view?.teamLocked;

  // 입장 성공 후: 실제 참가자 정보(전광판 기준 팀·이름)로 저장 정보를 맞추고, 마지막 사용 시각 갱신
  useEffect(() => {
    if (bot || !me || !profile) return;
    if (me.name !== profile.name || me.team !== profile.team) {
      setProfile({ ...profile, name: me.name, team: me.team });
      return;
    }
    saveSession({ room, name: me.name, team: me.team, pin: profile.pin, playerId: me.id });
  }, [bot, room, me?.id, me?.name, me?.team, profile?.pin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (bot || !me) return;
    const t = window.setInterval(() => touchSession(room), 60_000);
    return () => window.clearInterval(t);
  }, [bot, room, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 입장해 있는 동안 화면이 자동으로 꺼지지 않게 (탭을 벗어났다 돌아오면 자동 재요청)
  const wake = useWakeLock(!!me && !bot);

  const join = (p: Profile) => {
    setJoinError(null);
    // 수정(닉네임·팀)은 기존 PIN 유지
    requestJoin(editing ? 'edit' : 'new', { ...p, pin: p.pin ?? profile?.pin });
  };

  /** 방 나가기: 전광판에서 내 참가자를 삭제하고 이 기기의 입장 정보·신원을 모두 초기화 */
  const leave = () => {
    if (!window.confirm('방에서 나갈까요?\n내 점수가 삭제되고, 다시 들어오려면 새로 입장해야 해요.')) return;
    send({ type: 'LEAVE' });
    clearSession(room);
    clearIdentity();
    window.setTimeout(() => window.location.reload(), 350);
  };

  /** 입장 정보만 지우고 다시 시작 (방을 못 찾는 경우 등) */
  const resetAll = () => {
    clearSession(room);
    clearIdentity();
    window.location.reload();
  };

  const q = view?.round.question;
  const buzzIdx = me && view ? view.buzzer.order.findIndex((b) => b.playerId === me.id) : -1;
  const isOut = !!me && !!view?.buzzer.out.includes(me.id);
  const pressed = buzzIdx >= 0 || (!!view && pressedRound === view.buzzer.round);
  // 오답 패널티(잠금): 전광판이 보내 준 '남은 시간'을 이 폰의 시계로 카운트다운
  const [lockUntil, setLockUntil] = useState(0);
  const [lockTick, setLockTick] = useState(0);
  const lockLeftMs = Math.max(0, lockUntil - Date.now());
  const locked = lockLeftMs > 0;
  const canBuzz = !!view && view.buzzer.open && !pressed && !isOut && !locked && status.kind === 'connected';
  const canAnswer = !!q && view?.round.phase === 'live' && q.input !== 'buzzer' && status.kind === 'connected' && !sending;
  const mine = myAnswer && q && myAnswer.qid === q.id ? myAnswer.value : null;

  const buzz = () => {
    if (!canBuzz || !view || buzzedRound.current === view.buzzer.round) return;
    // 누르는 순간 바로: 진동 + 화면 번쩍 + 버튼 잠금('전송 중...') — 네트워크 응답을 기다리지 않음
    buzzedRound.current = view.buzzer.round;
    navigator.vibrate?.(100);
    setFlashKey((k) => k + 1);
    if (send({ type: 'BUZZ' })) setPressedRound(view.buzzer.round);
    else buzzedRound.current = -1; // 연결이 끊겨 못 보냈으면 다시 누를 수 있게
  };

  const answer = (value: string) => {
    if (!canAnswer || !q || submitLock.current) return;
    submitLock.current = true;
    navigator.vibrate?.(100);
    setFlashKey((k) => k + 1);
    if (send({ type: 'SUBMIT', value })) {
      setMyAnswer({ qid: q.id, value });
      setSending({ value, viewAt: view });
    } else submitLock.current = false;
  };

  // 전광판에서 새 스냅샷이 오면(= 내 제출이 반영됨) 잠금 해제. 응답이 오지 않아도 2.5초 뒤엔 풀어서 다시 누를 수 있게
  useEffect(() => {
    if (sending && view !== sending.viewAt) setSending(null);
  }, [view]);
  useEffect(() => {
    if (!sending) submitLock.current = false;
  }, [sending]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sending) return;
    const t = window.setTimeout(() => setSending(null), 2500);
    return () => window.clearTimeout(t);
  }, [sending]);
  // 버저를 눌렀는데 순서에 안 찍히면(전송 실패 등) 4초 뒤 다시 누를 수 있게
  useEffect(() => {
    if (pressedRound < 0 || buzzIdx >= 0) return;
    const t = window.setTimeout(() => {
      setPressedRound(-1);
      buzzedRound.current = -1;
    }, 4000);
    return () => window.clearTimeout(t);
  }, [pressedRound, buzzIdx]);

  const myLockMs = me && view ? (view.buzzer.locks[me.id] ?? 0) : 0;
  useEffect(() => {
    if (myLockMs > 0) {
      setLockUntil(Date.now() + myLockMs);
      // 오답 처리로 순서에서 빠졌으니 잠금이 풀리면 다시 누를 수 있게 이번 눌림 기록을 지움
      setPressedRound(-1);
      buzzedRound.current = -1;
    }
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (lockUntil <= Date.now()) return;
    const t = window.setInterval(() => {
      setLockTick((n) => n + 1);
      if (Date.now() >= lockUntil) window.clearInterval(t);
    }, 250);
    return () => window.clearInterval(t);
  }, [lockUntil]);
  void lockTick;

  // MC 가 나/우리 팀에게 점수를 주면 "+20점!" 토스트 + 진동
  const scoreToast = useScoreToast(view, me, !bot);

  // ── 테스트 봇 자동 행동 ──
  // 상태 스냅샷이 올 때마다 effect 가 다시 돌기 때문에, 예약 타이머는 화면이 사라질 때만 정리
  const botDone = useRef(new Set<string>());
  const botTimers = useRef<number[]>([]);
  const latest = useRef({ answer, send });
  latest.current = { answer, send };
  useEffect(() => () => botTimers.current.forEach((t) => window.clearTimeout(t)), []);
  useEffect(() => {
    if (!bot || !view || !me) return;
    const buzzKey = `b${view.buzzer.round}`;
    if (canBuzz && !botDone.current.has(buzzKey)) {
      botDone.current.add(buzzKey);
      if (Math.random() < 0.7) botTimers.current.push(window.setTimeout(() => latest.current.send({ type: 'BUZZ' }), 500 + Math.random() * 2500));
    }
    const ansKey = `a${q?.id}`;
    if (canAnswer && q && !botDone.current.has(ansKey)) {
      botDone.current.add(ansKey);
      const opts = q.input === 'ox' ? ['O', 'X'] : (q.choices ?? []).map((_, i) => String(i));
      const v = opts[Math.floor(Math.random() * opts.length)];
      botTimers.current.push(window.setTimeout(() => latest.current.answer(v), 1000 + Math.random() * 4000));
    }
  }, [bot, view, me, canBuzz, canAnswer, q]);

  if (!room) {
    return (
      <div className="phone center">
        <div className="card">
          <h2>방 코드가 없어요</h2>
          <p>전광판의 <b>참가자 입장 QR</b>을 찍어 주세요.</p>
        </div>
      </div>
    );
  }

  const header = (
    <header className="phone-head">
      <div>
        <b>{bot ? '🤖 테스트 봇' : '🎤 MT MC 키트'}</b> <span className="muted">방 {room}</span>
      </div>
      <span className={`conn ${status.kind}`}>
        {wake === 'active' && <span title="화면 꺼짐 방지 켜짐"> 🔆</span>} {status.kind === 'connected' ? '● 연결됨' : '연결 중…'}
        {!bot && me && (
          <button type="button" className="leave-btn" onClick={leave} title="방 나가기 (입장 정보 초기화)">
            나가기
          </button>
        )}
      </span>
    </header>
  );

  if (kicked) {
    return (
      <div className="phone">
        {header}
        <div className="card error">
          <h2>퇴장 처리되었어요</h2>
          <p>{joinError ?? 'MC 에 의해 퇴장 처리되었어요.'}</p>
          <p className="muted small">잘못된 경우 MC 에게 말해서 추방을 해제해 달라고 하세요.</p>
        </div>
      </div>
    );
  }

  if (status.kind === 'rejected') {
    return (
      <div className="phone">
        {header}
        <div className="card error">
          {status.reason}
          <button type="button" className="btn" onClick={resetAll}>
            입장 정보 지우고 다시 시작
          </button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="phone">
        {header}
        <div className="card center-text">
          <div className="spinner" />
          <p>{statusText(status)}</p>
          {status.kind === 'host-not-found' && (
            <button type="button" className="btn ghost sm" onClick={resetAll}>
              저장된 입장 정보 지우기
            </button>
          )}
        </div>
      </div>
    );
  }

  // 저장된 정보로 자동 입장하는 동안에는 입력 폼 대신 안내만 (깜빡임 방지)
  if (!me && profile && !joinError && !editing) {
    return (
      <div className="phone">
        {header}
        <div className="card center-text">
          <div className="spinner" />
          <p>
            <b>{profile.name}</b> 님으로 다시 입장하는 중…
          </p>
        </div>
      </div>
    );
  }

  if (!me || editing) {
    return (
      <div className="phone">
        {header}
        <JoinForm
          view={view}
          mode={me ? (editing ?? 'name') : 'new'}
          initial={me ? { name: me.name, team: me.team } : profile}
          error={joinError}
          onSubmit={join}
          onCancel={me ? () => { setEditing(null); setJoinError(null); } : undefined}
        />
      </div>
    );
  }

  const quizOn = !!view.round.kind && !!q;

  return (
    // 폰 세로: 위아래로 쌓임 / 폰 가로·태블릿: 왼쪽 내 정보 + 오른쪽 입력 (CSS 에서 배치)
    <div className="phone player" style={teamStyle(me.team)}>
      {flashKey > 0 && <div key={flashKey} className="screen-flash" aria-hidden />}
      {scoreToast && (
        <div key={scoreToast.id} className={`p-toast ${scoreToast.minus ? 'minus' : ''}`} role="status">
          <b>{scoreToast.text}</b>
          <small>{scoreToast.sub}</small>
        </div>
      )}
      {header}
      <MiniBoard view={view} me={me} />
      <BuzzBanner view={view} me={me} />
      <div className="p-layout">
      <aside className="p-side">
        <MeCard view={view} me={me} compact={quizOn} teamLocked={teamLocked} onEditName={() => { setJoinError(null); setEditing('name'); }} onEditTeam={() => { setJoinError(null); setEditing('team'); }} />
        {view.podium && <div className="p-podium">🏆 순위 발표 중! 전광판을 보세요</div>}
        {view.podium && <MyAwards view={view} me={me} />}
      </aside>

      <div className="p-main">
      {quizOn && q ? (
        <section className="p-quiz">
          <div className="p-quiz-head">
            <div>
              <div className="muted small">
                {view.round.kindEmoji} {view.round.kindTitle} · {view.round.categoryName}
              </div>
              <b>{view.round.number}번 문제</b>
            </div>
            {(q.input !== 'buzzer' || q.isBody) && <TimerRing timer={view.timer} size={56} showPaused={view.round.phase === 'live'} />}
          </div>

          {view.round.phase === 'ready' ? (
            <div className="p-wait">
              곧 문제가 나와요 👀
              {q.isBody && view.round.performer === me.id && <div className="p-perform-me">🙊 이번 설명자는 나! 문제가 공개되면 제시어가 떠요</div>}
              {view.round.rule && <div className="p-rule">📌 {view.round.rule}</div>}
              {view.penalty.on && view.round.question?.input === 'buzzer' && !isBuzzerless(view) && <div className="p-rule warn">⚠ {penaltyText(view.penalty)}</div>}
            </div>
          ) : (
            <>
              {/* 텍스트로 출제되는 문제는 폰에도 표시 — 줌인(사진)·음악·가사 낭독처럼 화면/소리로만 푸는 라운드는 숨김 */}
              {q.isBody && <PerformView view={view} me={me} word={word} />}
              {q.prompt && !q.isMusic && !q.isZoom && !q.isTts && !q.isBody && (
                <div className={`p-prompt ${view.round.kind === 'chosung' ? 'chosung' : view.round.kind === 'emoji' ? 'emoji' : ''}`}>{q.prompt}</div>
              )}
              {q.input === 'buzzer' && view.penalty.on && !isBuzzerless(view) && <div className="p-rule warn">⚠ {penaltyText(view.penalty)}</div>}
              {/* 가사 낭독·음악: MC 가 공개한 단계별 힌트 */}
              {view.round.hints.length > 0 && (
                <div className="p-hints">
                  {view.round.hints.map((h) => (
                    <div key={h} className="p-hint">{h}</div>
                  ))}
                </div>
              )}

              {q.input === 'buzzer' && isBuzzerless(view) && view.round.phase !== 'revealed' && (
                <div className="p-perform">
                  <b>📣 팀원들과 다 같이 외치세요!</b>
                  <small>팀전 이어말하기는 버저 없이 진행해요 — 먼저 들린 팀을 MC 가 판정해요</small>
                </div>
              )}
              {q.input === 'buzzer' && !q.isBody && !isBuzzerless(view) && (
                <Buzzer
                  open={view.buzzer.open}
                  pressed={pressed}
                  isOut={isOut}
                  buzzIdx={buzzIdx}
                  onPress={buzz}
                  disabled={!canBuzz}
                  red={q.isZoom || q.isTts}
                  lockSec={locked ? Math.ceil(lockLeftMs / 1000) : 0}
                  waitHint={
                    q.isMusic && view.round.phase === 'live'
                      ? '🎧 노래가 끝나면 버저가 열려요'
                      : q.isTts && view.round.phase === 'live'
                        ? '🤖 가사 낭독이 끝나면 버저가 열려요'
                        : undefined
                  }
                />
              )}

              {q.input === 'ox' && (
                <div className="p-ox">
                  {(['O', 'X'] as const).map((v) => (
                    <button
                      type="button"
                      key={v}
                      className={`${v} ${mine === v ? 'sel' : ''} ${sending?.value === v ? 'sending' : ''} ${resultClass(view, v)}`}
                      disabled={!canAnswer}
                      onClick={() => answer(v)}
                    >
                      {v === 'O' ? '⭕' : '❌'}
                    </button>
                  ))}
                </div>
              )}
              {sending && q.input !== 'buzzer' && <div className="p-sending">⏳ 전송 중...</div>}

              {q.input === 'choice' && (
                <div className="p-choice">
                  {q.choices?.map((c, i) => (
                    <button
                      type="button"
                      key={i}
                      className={`${mine === String(i) ? 'sel' : ''} ${sending?.value === String(i) ? 'sending' : ''} ${resultClass(view, String(i))}`}
                      style={{ ['--c' as string]: CHOICE_COLORS[i] }}
                      disabled={!canAnswer}
                      onClick={() => answer(String(i))}
                    >
                      <span className="num">{i + 1}</span>
                      <span>{sending?.value === String(i) ? '전송 중...' : c}</span>
                    </button>
                  ))}
                </div>
              )}

              {q.input === 'choice' && view.round.phase === 'live' && (
                <p className="p-change-note">답을 바꾸면 속도 기록이 갱신돼요</p>
              )}

              <ResultLine view={view} me={me} mine={mine} />
            </>
          )}
        </section>
      ) : (
        <>
          {/* 대기 화면: 팀원 목록 + 팀 응원 버튼 (게이지 100% → 축하 이펙트 + MC 보너스 알림) */}
          {!view.podium && <CheerPanel view={view} me={me} send={send} />}
          <Buzzer open={view.buzzer.open} pressed={pressed} isOut={isOut} buzzIdx={buzzIdx} onPress={buzz} disabled={!canBuzz} lockSec={locked ? Math.ceil(lockLeftMs / 1000) : 0} />
        </>
      )}
      </div>
      </div>
    </div>
  );
}

function resultClass(view: PublicView, value: string) {
  const r = view.round.reveal;
  if (!r?.correctValue) return '';
  return r.correctValue === value ? 'correct' : 'dim-out';
}

function ResultLine({ view, me, mine }: { view: PublicView; me: Player; mine: string | null }) {
  const { round } = view;
  const q = round.question!;
  if (round.phase === 'revealed' && round.reveal) {
    if (q.input === 'buzzer') return <div className="p-result">정답: <b>{round.reveal.answer}</b></div>;
    const submitted = round.reveal.answers[me.id];
    const ok = submitted !== undefined && submitted === round.reveal.correctValue;
    // 4지선다 스피드 채점: 내 순위와 받은 점수
    const speed = round.reveal.speed;
    const myIdx = speed ? speed.order.findIndex((o) => o.playerId === me.id) : -1;
    const myMs = myIdx >= 0 ? speed!.order[myIdx].ms : null;
    const gain = !speed || !ok ? undefined : speed.mode === 'individual' ? speed.points[me.id] : speed.points[String(me.team)];
    return (
      <div className={`p-result ${ok ? 'ok' : 'no'}`}>
        {submitted === undefined ? '제출하지 않았어요' : ok ? '🎉 정답!' : '😢 오답'}
        {ok && speed && (
          <span className="p-speed">
            ⚡ {myIdx + 1}등{myMs !== null ? ` · ${(myMs / 1000).toFixed(2)}초` : ''}
            {gain !== undefined && ` · ${speed.mode === 'individual' ? '' : '우리 팀 '}+${gain}점`}
          </span>
        )}
        <small>정답: {round.reveal.answer}</small>
      </div>
    );
  }
  if (q.input === 'buzzer') return null;
  if (round.phase === 'closed') return <div className="p-result">⏰ 마감! 정답 공개를 기다려요</div>;
  const received = round.answeredIds.includes(me.id);
  return <div className="p-result muted">{mine ? (received ? '제출 완료 · 마감 전까지 바꿀 수 있어요' : '전송 중…') : '정답을 골라 주세요'}</div>;
}

function Buzzer({
  open,
  pressed,
  isOut,
  buzzIdx,
  onPress,
  disabled,
  waitHint,
  red,
  lockSec = 0,
}: {
  open: boolean;
  pressed: boolean;
  isOut: boolean;
  buzzIdx: number;
  onPress: () => void;
  disabled: boolean;
  /** 버저가 닫혀 있을 때 안내 문구 */
  waitHint?: string;
  /** 줌인·가사 퀴즈: 대형 빨간 [버저 누르기!] */
  red?: boolean;
  /** 오답 패널티로 잠긴 남은 초 (0 이면 잠금 아님) */
  lockSec?: number;
}) {
  // MC 가 버저를 잠그면(닫으면) 눌렀던 상태(초록)·기회 끝 표시를 풀고 처음 '대기 중' 모양으로 돌아감
  // (누른 순서는 전광판·상단 배너에 그대로 남음. 오답 패널티 잠금 카운트다운은 계속 표시)
  const showPressed = open && pressed;
  const showOut = open && isOut;
  return (
    <button type="button" className={`buzzer ${red ? 'red' : ''} ${open && !isOut ? 'open' : ''} ${showPressed ? 'pressed' : ''} ${showPressed && buzzIdx < 0 ? 'sending' : ''} ${showOut ? 'out' : ''} ${lockSec > 0 ? 'locked' : ''}`} onPointerDown={onPress} disabled={disabled}>
      {lockSec > 0 ? `🔒 ${lockSec}초 뒤에 다시!` : showOut ? '이번 문제 기회 끝' : showPressed ? (buzzIdx >= 0 ? `${buzzIdx + 1}번째로 눌렀어요!` : '전송 중...') : open ? (red ? '버저 누르기!' : '누르기!') : '대기 중'}
      <small>
        {lockSec > 0
          ? '오답 패널티로 잠시 잠겼어요'
          : showOut
            ? '다른 사람의 답을 기다려요'
            : open
              ? (showPressed ? 'MC의 판정을 기다려요' : '가장 먼저 누르세요')
              : buzzIdx >= 0
                ? `버저가 잠겼어요 · 내 순서 ${buzzIdx + 1}번`
                : (waitHint ?? 'MC가 버저를 열면 누를 수 있어요')}
      </small>
    </button>
  );
}

/**
 * 폰 상단 미니 전광판: 지금 모드(개인/팀)의 내 등수·총점과 1등·바로 위 순위와의 점수 차이.
 * 동점은 같은 등수 (공동 1위 등)
 */
function MiniBoard({ view, me }: { view: PublicView; me: Player }) {
  const team = view.mode === 'team';
  const ranked = team ? rankTeams(view.teams) : rankPlayers(view.players);
  const mine = team ? ranked.find((r) => (r.item as { teamId?: number }).teamId === me.team) : ranked.find((r) => (r.item as Player).id === me.id);
  if (!mine) return null;
  const score = (r: { item: unknown }) => (team ? (r.item as { teamScore: number }).teamScore : (r.item as Player).personalScore);
  const myScore = score(mine);
  const leader = ranked[0];
  const above = [...ranked].reverse().find((r) => score(r) > myScore); // 나보다 점수가 높은 사람 중 가장 가까운 순위
  const label = team ? `👥 ${view.teams.find((t) => t.teamId === me.team)?.teamName ?? '우리 팀'}` : '🙋 내';
  const tie = ranked.filter((r) => r.rank === mine.rank).length > 1;
  return (
    <div className="mini-board" role="status">
      <b>
        {label} {tie ? '공동 ' : ''}
        {mine.rank}위
      </b>
      <b className="mb-score">{myScore}점</b>
      <span className="mb-gap">
        {mine.rank === 1 ? (
          tie ? '선두 그룹!' : `🥇 선두! 2위와 ${(ranked[1] ? myScore - score(ranked[1]) : 0)}점 차`
        ) : (
          `1위와 ${score(leader) - myScore}점 차${above && above !== leader ? ` · 바로 위와 ${score(above) - myScore}점` : ''}`
        )}
      </span>
    </div>
  );
}

/** 누군가 버저를 먼저 누르면 모든 폰에 "1번: OO님 답변 중" 배너 */
function BuzzBanner({ view, me }: { view: PublicView; me: Player }) {
  const first = view.buzzer.order[0];
  if (!first || view.round.phase === 'revealed') return null;
  const who = view.players.find((p) => p.id === first.playerId);
  if (!who) return null;
  const mineFirst = who.id === me.id;
  const myIdx = view.buzzer.order.findIndex((b) => b.playerId === me.id);
  return (
    <div key={first.playerId} className={`buzz-banner ${mineFirst ? 'mine' : ''}`} role="status">
      <span className="bb-num">1번</span>
      <b>{mineFirst ? '내가 답변 중! 말씀하세요 🎤' : `${who.name}님 답변 중`}</b>
      {view.mode === 'team' && <small>{view.teams.find((t) => t.teamId === who.team)?.teamName}</small>}
      {!mineFirst && myIdx > 0 && <small>내 순서 {myIdx + 1}번</small>}
    </div>
  );
}

function MeCard({ view, me, compact, teamLocked, onEditName, onEditTeam }: { view: PublicView; me: Player; compact: boolean; teamLocked: boolean; onEditName: () => void; onEditTeam: () => void }) {
  const myRank = rankPlayers(view.players).find((r) => r.item.id === me.id)?.rank;
  const myTeam = view.teams.find((t) => t.teamId === me.team)!;
  const teamRank = rankTeams(view.teams).find((r) => r.item.teamId === me.team)?.rank;
  return (
    <section className={`me-card ${compact ? 'compact' : ''}`}>
      <div className="me-name">
        {me.name}
        <span className="me-team">
          {' '}
          · {myTeam.teamName}
          {teamLocked && <span title="MC 가 팀 변경을 잠갔어요"> 🔒</span>}
        </span>
        <button type="button" className="link-btn" onClick={onEditName}>
          닉네임 변경
        </button>
        <button
          type="button"
          className="link-btn"
          disabled={teamLocked}
          title={teamLocked ? 'MC 가 팀 변경을 잠갔어요' : undefined}
          onClick={onEditTeam}
        >
          {teamLocked ? '🔒 팀 변경 잠김' : '팀 변경'}
        </button>
      </div>
      <div className="me-scores">
        <div className={view.mode === 'individual' ? 'active' : ''}>
          <small>내 개인 점수</small>
          <b>{me.personalScore}</b>
          <small>
            {myRank}위 / {view.players.length}명
          </small>
        </div>
        <div className={view.mode === 'team' ? 'active' : ''}>
          <small>우리 팀 점수</small>
          <b>{myTeam.teamScore}</b>
          <small>{teamRank}위 / {view.teams.length}팀</small>
        </div>
      </div>
      {!compact && (
        <div className="mode-note">
          지금은 <b>{view.mode === 'individual' ? '🙋 개인전' : '👥 팀전'}</b> 진행 중
        </div>
      )}
    </section>
  );
}

function JoinForm({
  view,
  mode,
  initial,
  error,
  onSubmit,
  onCancel,
}: {
  view: PublicView;
  /** new: 처음 입장(닉네임+PIN+팀) / name: 닉네임만 수정 / team: 팀만 수정 */
  mode: 'new' | 'name' | 'team';
  initial: Profile | null;
  error: string | null;
  onSubmit: (p: Profile) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [pin, setPin] = useState('');
  // MC 가 팀 수를 줄여서 없어진 팀이면 다시 고르게
  const [team, setTeam] = useState<TeamId | null>(initial?.team && view.teams.some((t) => t.teamId === initial.team) ? initial.team : null);
  const locked = view.teamLocked && mode !== 'new';
  const pinOk = mode !== 'new' || /^\d{4}$/.test(pin);
  const ok = name.trim().length > 0 && team !== null && pinOk && !(mode === 'team' && locked);

  return (
    <form
      className="join card"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSubmit({ name: name.trim(), team: team!, pin: mode === 'new' ? pin : undefined });
      }}
    >
      <h2>{mode === 'new' ? '입장하기' : mode === 'name' ? '닉네임 변경' : '팀 변경'}</h2>
      {mode === 'new' && (
        <p className="muted small">
          나갔다가 다시 들어오거나 다른 폰으로 바꿀 땐 <b>같은 닉네임 + 같은 PIN</b>으로 입장하세요. 점수와 팀이 그대로 이어져요.
        </p>
      )}
      {error && <div className="join-error">⚠ {error}</div>}
      {mode !== 'team' && (
        <label>
          닉네임
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={12} placeholder="최대 12자" autoFocus />
        </label>
      )}
      {mode === 'new' && (
        <label>
          PIN (숫자 4자리)
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            autoComplete="off"
            placeholder="예: 1234"
            className="pin-input"
          />
          <small className="muted">다른 사람이 내 닉네임으로 점수를 가로채지 못하게 막아요. 잊지 마세요!</small>
        </label>
      )}
      {mode !== 'name' && (
        <>
          <div className="label">
            소속 팀 {locked && <span title="MC 가 팀 변경을 잠갔어요">🔒 잠김</span>}
          </div>
          <div className={`team-pick n${view.teams.length}`}>
            {view.teams.map(({ teamId: t }) => (
              <button
                type="button"
                key={t}
                className={team === t ? 'sel' : ''}
                disabled={locked}
                style={{ ['--team' as string]: TEAM_COLORS[t] }}
                onClick={() => setTeam(t)}
              >
                {view.teams.find((x) => x.teamId === t)?.teamName ?? `${t}팀`}
                <small>{view.players.filter((p) => p.team === t).length}명</small>
              </button>
            ))}
          </div>
          {locked && <p className="muted small">🔒 MC 가 팀 변경을 잠가 두었어요. 게임이 끝나면 풀릴 수 있어요.</p>}
        </>
      )}
      <button type="submit" className="btn go big" disabled={!ok}>
        {mode === 'new' ? '입장!' : '저장'}
      </button>
      {onCancel && (
        <button type="button" className="btn ghost" onClick={onCancel}>
          취소
        </button>
      )}
    </form>
  );
}

/** 응원 게이지를 채우는 데 필요한 횟수 (전광판 reducer 의 cheerGoal 과 같은 계산 — 화면 즉시 반응용 추정치) */
const estimateGoal = (online: number) => Math.max(40, Math.min(250, online * 25));

/**
 * 대기 화면 팀 응원: 우리 팀 접속자 목록 + [팀 응원하기] 연타 버튼.
 * 누른 횟수는 0.3초마다 모아서 전광판에 보내고, 화면 게이지는 기다리지 않고 바로 올라감
 */
function CheerPanel({ view, me, send }: { view: PublicView; me: Player; send: (m: ClientMsg) => boolean }) {
  const key = String(me.team);
  const team = view.teams.find((t) => t.teamId === me.team);
  const members = view.players.filter((p) => p.team === me.team).sort((a, b) => Number(b.online) - Number(a.online) || a.joinedAt - b.joinedAt);
  const online = members.filter((p) => p.online).length;
  const server = view.cheer.gauge[key] ?? 0;
  const lastSeq = view.cheer.last?.seq ?? 0;

  const pending = useRef(0);
  const sendRef = useRef(send);
  sendRef.current = send;
  const [local, setLocal] = useState(0);
  const [tapKey, setTapKey] = useState(0);
  const [celebrate, setCelebrate] = useState(false);
  const seenSeq = useRef(lastSeq);

  useEffect(() => {
    const t = window.setInterval(() => {
      const n = pending.current;
      if (!n) return;
      pending.current = 0;
      sendRef.current({ type: 'CHEER', taps: Math.min(10, n) });
    }, 300);
    return () => window.clearInterval(t);
  }, []);
  // 전광판 값이 오면 내 추정치는 버림
  useEffect(() => setLocal(0), [server, lastSeq]);

  // 우리 팀 게이지가 가득 참 → 축하 (폰마다 시계가 달라서 시각 대신 seq 변화로 판단)
  useEffect(() => {
    if (lastSeq <= seenSeq.current) return;
    seenSeq.current = lastSeq;
    if (view.cheer.last?.teamId !== me.team) return;
    setCelebrate(true);
    navigator.vibrate?.([80, 60, 80, 60, 240]);
    const t = window.setTimeout(() => setCelebrate(false), 3500);
    return () => window.clearTimeout(t);
  }, [lastSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = Math.min(server >= 100 ? 100 : 99, server + (local * 100) / estimateGoal(Math.max(1, online)));
  const tap = () => {
    pending.current += 1;
    setLocal((n) => n + 1);
    setTapKey((k) => k + 1);
    navigator.vibrate?.(12);
  };

  return (
    <section className={`cheer-panel ${celebrate ? 'celebrate' : ''}`}>
      <div className="cheer-head">
        <b>📣 {team?.teamName ?? '우리 팀'} 응원석</b>
        <small className="muted">다음 라운드 준비 중</small>
      </div>
      <ul className="cheer-members">
        {members.map((p) => (
          <li key={p.id} className={`${p.online ? '' : 'off'} ${p.id === me.id ? 'me' : ''}`}>
            <span className="dot" />
            {p.name}
            {p.id === me.id && <small> (나)</small>}
          </li>
        ))}
      </ul>
      <div className="cheer-gauge big" role="meter" aria-valuenow={Math.round(shown)} aria-valuemin={0} aria-valuemax={100} aria-label="우리 팀 응원 게이지">
        <span style={{ width: `${shown}%` }} />
        <em>{Math.floor(shown)}%</em>
      </div>
      <button type="button" className="cheer-btn" onPointerDown={tap}>
        {tapKey > 0 && <span key={tapKey} className="cheer-pop" aria-hidden>+1</span>}
        {celebrate ? '🎉 게이지 MAX! 🎉' : '📣 팀 응원하기!'}
        <small>{celebrate ? 'MC 에게 보너스 알림이 갔어요' : '연타해서 100% 를 채우세요'}</small>
      </button>
      {view.teams.length > 1 && (
        <div className="cheer-rivals">
          {view.teams
            .filter((t) => t.teamId !== me.team)
            .map((t) => (
              <div key={t.teamId} style={teamStyle(t.teamId)}>
                <span>{t.teamName}</span>
                <div className="cheer-gauge sm">
                  <span style={{ width: `${Math.min(100, view.cheer.gauge[String(t.teamId)] ?? 0)}%` }} />
                </div>
              </div>
            ))}
        </div>
      )}
      {celebrate && (
        <div className="confetti phone" aria-hidden>
          {Array.from({ length: 18 }, (_, i) => (
            <i key={i} style={{ left: `${(i * 53) % 100}%`, animationDelay: `${(i % 6) * 0.07}s`, background: i % 2 ? TEAM_COLORS[me.team] : '#ffe347' }} />
          ))}
        </div>
      )}
    </section>
  );
}

/** 순위 발표 때 내가 받은 특별상 */
function MyAwards({ view, me }: { view: PublicView; me: Player }) {
  const mine = (view.awards ?? []).filter((a) => a.playerId === me.id);
  if (!mine.length) return null;
  return (
    <div className="p-awards">
      {mine.map((a) => (
        <div key={a.id} className="p-award">
          <span>{a.emoji}</span>
          <b>{a.title} 수상!</b>
          <small>{a.value}</small>
        </div>
      ))}
    </div>
  );
}

/** 몸으로 말해요: 설명자는 제시어를 크게, 나머지는 누가 설명 중인지 */
function PerformView({ view, me, word }: { view: PublicView; me: Player; word: string | null }) {
  const performer = view.players.find((p) => p.id === view.round.performer);
  const mine = performer?.id === me.id;
  if (view.round.phase === 'revealed') return null;
  if (mine) {
    return (
      <div className="p-perform secret">
        <small>🤫 내 제시어 — 다른 사람에게 보여 주지 마세요</small>
        <b className="p-perform-word">{word ?? '…'}</b>
        <small>말·소리·입모양 금지! 몸으로만 설명하세요</small>
      </div>
    );
  }
  const sameTeam = performer && performer.team === me.team;
  return (
    <div className="p-perform">
      <b>🙊 {performer ? `${performer.name}님이` : '설명자가'} 몸으로 설명 중!</b>
      <small>{view.mode === 'team' && performer ? (sameTeam ? '우리 팀이에요 — 정답을 큰 소리로 외치세요! 📣' : '다른 팀 차례예요 — 조용히 구경해요 🤫') : '정답을 알겠으면 큰 소리로 외치세요! 📣'}</small>
    </div>
  );
}
