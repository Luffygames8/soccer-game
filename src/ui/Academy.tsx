import { useEffect, useRef, useState } from 'react';
import type { CoachingPlace, Person } from '../sim/types';
import { CAREER, COACHING, YOUTH } from '../sim/rules';
import { planned } from '../sim/plans';
import { percent, planName, Progress, seasonChange } from './Plan';
import { candidates, coachingDelegated, firstTraining, hasPlaces, placesOf } from '../sim/coaching';
import { project } from '../sim/projects';
import { members } from '../sim/squad';
import { ovr } from '../sim/ratings';
import { promoteError } from '../sim/market';
import { DOMESTIC, leagueOf } from '../sim/leagues';
import { academyRecognition, alumni, appearances, creditDay, goalsScored } from '../sim/careers';
import { LEADERS } from '../sim/released';
import { youthLeaders, youthLine, youthOn, youthRating, youthTable } from '../sim/youth';
import { Portrait, Stadium } from './art';
import { Header, PlayerRow, RowHead, Section, Stats, Tabs, useGame } from './common';
import { story } from './Story';
import { ability, name, playerAge, seasonLabel, shortName, dateLabel } from './view';

/** The two named places. The sim does not record who picked each one, only who is choosing now. */
function Coaching() {
  const { s, act, go, tab } = useGame();
  const [, setClubView] = tab('club', 'Legacy');
  const me = s.userClub;
  /** A change that would drop a named player waits here. It is never saved, and any other change to the career drops it. */
  const [pending, setPending] = useState<{ rev: number; slot: number; id: string } | null>(null);
  const preview = pending?.rev === s.rev ? pending : null;
  const panel = useRef<HTMLDivElement>(null);
  const selects = useRef<(HTMLSelectElement | null)[]>([]);
  const refocus = useRef<number | null>(null);
  useEffect(() => {
    // Centred, so the sticky action never covers the answers.
    if (preview) { panel.current?.focus(); panel.current?.scrollIntoView({ block: 'center' }); }
    else if (refocus.current !== null) { selects.current[refocus.current]?.focus(); refocus.current = null; }
  }, [preview]);
  if (!hasPlaces(s, me)) {
    if (project(s, me, 'coaching')) return <p className="pad">Individual coaching places start next season. Until then the project adds coaching for every academy player.</p>;
    return <button className="link pad" onClick={() => { setClubView('Projects'); go({ name: 'club' }); }}>Coaching places come with a project in Club &gt; Projects</button>;
  }
  const places = placesOf(s, me);
  const locked = places.filter((x) => x.started);
  const open = places.filter((x) => !x.started);
  const staff = coachingDelegated(s);
  const pool = candidates(s, me).filter((p) => !locked.some((x) => x.personId === p.id));
  const starts = (place: CoachingPlace) => {
    const match = firstTraining(s, place);
    return match === null ? 'too late to train this season' : `can change · training counts at the ${dateLabel(match)} match`;
  };
  /** Send the open places as they would be after this one change. */
  const choose = (slot: number, id: string) => {
    const next = Array.from({ length: COACHING.places - locked.length }, (_, i) => (i === slot ? id : open[i]?.personId ?? ''));
    return act({ type: 'coach', personIds: next.filter(Boolean) });
  };
  const pick = (slot: number, id: string) => {
    const held = open[slot]?.personId;
    if (held && id !== held) setPending({ rev: s.rev, slot, id });
    else { setPending(null); if (!held && id) choose(slot, id); }
  };
  const close = (slot: number) => { refocus.current = slot < 0 ? null : slot; setPending(null); };
  /** Named players the staff would not keep, if the choice went back to them. */
  const staffPicks = pool.slice(0, COACHING.places - locked.length).map((p) => p.id);
  const dropped = open.filter((x) => !staffPicks.includes(x.personId)).map((x) => s.people[x.personId]);
  const handBack = (value: boolean) => {
    if (value && dropped.length) setPending({ rev: s.rev, slot: -1, id: '' });
    else { setPending(null); act({ type: 'delegate', key: 'coaching', value }); }
  };
  return (
    <Section title="Individual coaching">
      <p className="meta pad">{COACHING.places} places this season: +{COACHING.bonus * 100}% on earned training growth, at most +{COACHING.cap} overall. A place locks once training begins, and a new name counts from the next training period.</p>
      <label className="check"><input type="checkbox" checked={staff || preview?.slot === -1} onChange={(e) => handBack(e.target.checked)} />Staff choose the places</label>
      {preview?.slot === -1 && (
        <div ref={panel} tabIndex={-1} role="group" aria-label="Confirm handing the choice to the staff" className="card urgent">
          <p><b>{dropped.map(shortName).join(' and ')} {dropped.length > 1 ? 'lose their places' : 'loses their place'}.</b> Staff pick someone else.</p>
          <p className="meta">Naming them again starts afresh, from the next training period.</p>
          <div className="actions flush">
            <button className="secondary" onClick={() => close(-1)}>Cancel</button>
            <button className="secondary" onClick={() => { if (act({ type: 'delegate', key: 'coaching', value: true })) close(-1); }}>Confirm</button>
          </div>
        </div>
      )}
      <p className="meta pad">{staff ? 'Staff are picking. Choosing a player yourself takes over.' : 'You are choosing. Names stay until you change them.'}</p>
      {locked.map((x) => {
        const p = s.people[x.personId];
        const here = p.clubId === me && p.squad === 'academy';
        return <PlayerRow key={x.personId} person={p} sub={`Locked · ${here ? 'training has begun' : 'no longer in the academy'}`} />;
      })}
      {Array.from({ length: COACHING.places - locked.length }, (_, i) => {
        const held = open[i] && s.people[open[i].personId];
        const n = locked.length + i + 1;
        const asking = held && preview?.slot === i ? preview : null;
        const incoming = asking && s.people[asking.id];
        return (
          <div key={n}>
          <div className="controls place">
            {held && <button className="icon-btn" aria-label={`Open ${name(held)}`} onClick={() => go({ name: 'player', id: held.id })}><Portrait person={held} years={playerAge(s, held)} club={s.clubs[me]} /></button>}
            <label>Place {n} · {held ? `${starts(open[i])}${held.injuredUntil > s.day ? ' · injured' : ''}` : 'empty'}
              <select ref={(el) => { selects.current[i] = el; }} value={asking ? asking.id : held?.id ?? ''} onChange={(e) => pick(i, e.target.value)}>
                <option value="">No one</option>
                {pool.filter((p) => p.id === held?.id || !open.some((x) => x.personId === p.id)).map((p) => (
                  <option key={p.id} value={p.id}>{shortName(p)} · {p.role} · {playerAge(s, p)} · OVR {Math.round(ovr(p))}{p.injuredUntil > s.day ? ' · injured' : ''}</option>
                ))}
              </select>
            </label>
          </div>
          {asking && held && (
            <div ref={panel} tabIndex={-1} role="group" aria-label={`Confirm change to place ${n}`} className="card urgent">
              <p><b>{shortName(held)} loses their place.</b> {incoming ? `${shortName(incoming)} takes it.` : 'No one replaces them.'}</p>
              <p className="meta">Naming {shortName(held)} again starts afresh, from the next training period.{staff ? ' You also take over the choice from the staff.' : ''}</p>
              <div className="actions flush">
                <button className="secondary" onClick={() => close(i)}>Cancel</button>
                <button className="secondary" onClick={() => { if (choose(i, asking.id)) close(i); }}>Confirm</button>
              </div>
            </div>
          )}
          </div>
        );
      })}
      {!pool.length && !locked.length && <p className="empty">No academy player aged {COACHING.maxAge} or under yet.</p>}
    </Section>
  );
}

function Training({ kids }: { kids: Person[] }) {
  const { s, act } = useGame();
  const live = planned(s);
  return (
    <>
      {live ? <>
        <label className="check"><input type="checkbox" checked={s.delegation.training} onChange={(e) => act({ type: 'delegate', key: 'training', value: e.target.checked })} />Staff set plans each season</label>
        <p className="meta pad">At the first training of each season, for senior and academy players. Plans you set yourself are left alone.</p>
      </> : <p className="pad">Development plans start next season.</p>}
      <div className="row head"><span className="who">Player and plan</span><span className="col wide-col">{live ? 'Season' : ''}</span><span className="col">Mins</span></div>
      {kids.map((p) => <PlayerRow key={p.id} person={p} cols={[live ? seasonChange(p, s.season) : '', p.recent.minutes.reduce((a, b) => a + b, 0)]}
        sub={<>{p.role} · {planName(p, p.focus)}{live ? ` · ${p.planOwn ? 'yours' : 'staff'}` : ''}{p.retrain && <span className="under">Learning {p.retrain.role} {percent(p)}%<Progress person={p} /></span>}</>} />)}
      {live && kids.length > 0 && <p className="meta pad">Season: ability change since this season's first training. Open a player to change their plan.</p>}
      {!kids.length && <p className="empty">No academy players yet.</p>}
    </>
  );
}

/** The academies' own season: the same fixtures as the first teams. Marks of other clubs' players appear only in the leaders list. */
function Competition() {
  const { s } = useGame();
  if (!youthOn(s)) return <p className="pad">The academy competition starts next season.</p>;
  const me = s.userClub;
  const league = leagueOf(s, me);
  const results = s.youth?.season === s.season ? s.youth.results : {};
  const mine = s.fixtures.filter((f) => f.season === s.season && (f.home === me || f.away === me)).sort((a, b) => a.day - b.day);
  const shown = [...mine.filter((f) => results[f.id]).slice(-3), ...mine.filter((f) => !results[f.id] && !f.result).slice(0, 2)];
  const table = youthTable(s, league);
  const squad = Object.values(s.people)
    .flatMap((p) => { const line = youthLine(p, s.season); return line?.clubId === me ? [{ p, line }] : []; })
    .sort((a, b) => youthRating(b.line) - youthRating(a.line) || a.p.id.localeCompare(b.p.id));
  const leaders = youthLeaders(s, league).slice(0, LEADERS);
  const past = (s.youthHistory ?? []).filter((h) => (h.league ?? DOMESTIC) === league).reverse();
  return (
    <>
      <Section title="Results and fixtures">
        {shown.map((f) => {
          const home = f.home === me;
          const r = results[f.id];
          const [own, theirs] = r ? (home ? r : [r[1], r[0]]) : [0, 0];
          return (
            <div key={f.id} className="row">
              <span className="who"><b>{home ? 'v' : 'at'} {s.clubs[home ? f.away : f.home].short}</b><small>Round {f.round + 1} · {dateLabel(f.day)}</small></span>
              <span className="col wide-col">{r ? `${own > theirs ? 'Won' : own < theirs ? 'Lost' : 'Drew'} ${own}–${theirs}` : 'To play'}</span>
            </div>
          );
        })}
        {!shown.length && <p className="empty">No matches left this season.</p>}
      </Section>
      <Section title="Academy table">
        <table className="data tight">
          <thead><tr><th className="left">Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead>
          <tbody>{table.map((r, i) => (
            <tr key={r.clubId} className={r.clubId === me ? 'active' : ''} aria-current={r.clubId === me ? 'true' : undefined}>
              <td className="left">{i + 1}. {s.clubs[r.clubId].short}</td><td>{r.played}</td><td>{r.won}</td><td>{r.drawn}</td><td>{r.lost}</td><td>{r.gf - r.ga > 0 ? '+' : ''}{r.gf - r.ga}</td><td><b>{r.points}</b></td>
            </tr>
          ))}</tbody>
        </table>
      </Section>
      <Section title="Your players this season">
        {squad.length > 0 && <RowHead who="Player · apps, minutes" heads={['G', 'A', 'Avg']} tight />}
        {squad.map(({ p, line }) => <PlayerRow key={p.id} person={p} sub={`${line.apps} ${line.apps === 1 ? 'app' : 'apps'} · ${line.minutes} min`} cols={[line.goals, line.assists, youthRating(line).toFixed(1)]} heads={['Goals', 'Assists', 'Average mark']} tight />)}
        {!squad.length && <p className="empty">No academy matches played yet.</p>}
      </Section>
      <Section title="League leaders">
        {leaders.length > 0 && <div className="row head"><span className="who">Ranked by average mark</span><span className="col">G</span><span className="col">Avg</span></div>}
        {/* A rival's mark would give away ability you have not scouted: only your own players show one. */}
        {leaders.map(({ p, line }, i) => <PlayerRow key={p.id} person={p} lead={i + 1} active={line.clubId === me} sub={s.clubs[line.clubId].short} cols={[line.goals, line.clubId === me ? youthRating(line).toFixed(1) : '—']} />)}
        {!leaders.length && <p className="empty">No one has played {YOUTH.minApps} matches yet.</p>}
      </Section>
      <Section title="Past seasons">
        {past.map((h) => {
          const best = h.best ? s.people[h.best] : undefined;
          const club = best && youthLine(best, h.season)?.clubId;
          return (
            <div key={h.season}>
              <p className="pad"><b>{seasonLabel(h.season)}</b> · Champions {s.clubs[h.champion].short}{h.userRank ? ` · you finished ${h.userRank}` : ''}</p>
              {best ? <PlayerRow person={best} sub={`Best player${club ? ` · ${s.clubs[club].short}` : ''}`} />
                : <p className="meta pad">No best player was named.</p>}
            </div>
          );
        })}
        {!past.length && <p className="empty">Champions and best players appear after a full season.</p>}
      </Section>
    </>
  );
}

const SHOWN = 30;

/** Where former academy players are now, and what the academy has to show for itself. A record only. */
function Alumni({ away }: { away: Person[] }) {
  const { s } = useGame();
  const r = academyRecognition(s);
  const honours = (id: string) => {
    const mine = s.milestones.filter((m) => m.personId === id);
    const count = (types: string[], one: string, many: string) => {
      const n = mine.filter((m) => types.includes(m.type)).length;
      return n ? `${n} ${n === 1 ? one : many}` : '';
    };
    return [count(['award', 'award-youth', 'academy-honour'], 'award', 'awards'), count(['title'], 'league title', 'league titles'),
      mine.some((m) => m.type === 'induction') ? 'Hall of Fame' : ''].filter(Boolean).join(' · ');
  };
  const rest = away.length - SHOWN;
  const BRIEF = 21; // days: the longest a training interval runs
  return (
    <>
      <Section title="Academy recognition">
        <div className="card recognition">
          <p><b className="verdict">{r.tier}</b></p>
          <Stats items={[[r.graduates, 'Graduates'], [r.debuts, 'Played senior'], [r.regulars, `${CAREER.regular}+ apps`], [r.honoured, 'Award winners']]} />
          <p className="meta">Counts players who trained or played in your academy, and what they did from then on. It is a record only, with no gameplay bonus.</p>
        </div>
      </Section>
      <Section title="Alumni">
        {away.slice(0, SHOWN).map((p) => {
          const apps = appearances(p), goals = goalsScored(p);
          const won = honours(p.id);
          const last = story(s, p).at(-1);
          const where = p.clubId ? s.clubs[p.clubId].name : p.squad === 'retired' ? 'Retired' : p.squad === 'departed' ? 'Left the game' : 'Unattached';
          return <PlayerRow key={p.id} person={p} sub={<>
            <span className="under">{where} · {playerAge(s, p)}</span>
            {creditDay(s, p) === null && <span className="under">{(p.trainingDays[s.userClub] ?? 0) < BRIEF
              ? 'Brief stay: no completed training or academy match' : 'No academy training or match on record from this period'}</span>}
            <span className="under">{apps} league {apps === 1 ? 'app' : 'apps'} · {goals} {goals === 1 ? 'goal' : 'goals'}</span>
            {won && <span className="under honours">{won}</span>}
            {last && <span className="under">Latest: {last.text}{last.day >= 0 ? ` (${dateLabel(last.day)})` : ''}</span>}
          </>} />;
        })}
        {rest > 0 && <p className="meta pad">And {rest} more, with fewer appearances.</p>}
        {!away.length && <p className="empty">Graduates who move on will be followed here.</p>}
      </Section>
    </>
  );
}

export function Academy() {
  const { s, go, tab } = useGame();
  const [view, setView] = tab('academy', 'Prospects');
  const kids = members(s, s.userClub, 'academy').sort((a, b) => ovr(b) - ovr(a));
  const seniors = members(s, s.userClub, 'senior');
  const bar = [...seniors].sort((a, b) => ovr(b) - ovr(a))[17];
  const ready = kids.filter((p) => bar && ovr(p) >= ovr(bar) - 4);
  const away = alumni(s);
  return (
    <>
      <Header title="Academy" />
      <Stadium club={s.clubs[s.userClub]} training />
      <Stats items={[[`${kids.length}/12`, 'Players'], [ready.length, 'Ready'], [away.length, 'Alumni away']]} />
      <Tabs value={view} onChange={setView} items={['Prospects', 'Training', 'Competition', 'Alumni']} />
      {view === 'Prospects' && <>
        <Coaching />
        <div className="row head"><span className="who">Player</span><span className="col">Age</span><span className="col">OVR</span><span className="col wide-col">Pot.</span></div>
        {kids.map((p) => <PlayerRow key={p.id} person={p} sub={p.role} cols={[playerAge(s, p), Math.round(ovr(p)), <span className="range">{ability(s, p).potentialLabel}</span>]} heads={['Age', 'Ability', 'Potential']} />)}
        {kids[0] && <p className="note">Coach: {ready[0] ? `${ready[0].last} could handle senior minutes.` : `${kids[0].last} leads the group but needs more time.`}</p>}
        {!kids.length && <p className="empty">New players arrive at the end of each season. You can also sign trialists from Scout.</p>}
        {kids[0] && <div className="sticky"><button className="primary" disabled={!!promoteError(s, ready[0] ?? kids[0])} onClick={() => go({ name: 'player', id: (ready[0] ?? kids[0]).id })}>Review promotion</button></div>}
      </>}
      {view === 'Training' && <Training kids={kids} />}
      {view === 'Competition' && <Competition />}
      {view === 'Alumni' && <Alumni away={away} />}
    </>
  );
}
