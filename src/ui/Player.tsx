import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { FAMILIES, FAMILY_NAMES, FAMILY_SKILLS, MONEY, ROLE_NAMES, ROLE_WEIGHTS, SKILLS, TALK, YOUTH } from '../sim/rules';
import { talksOn, WISH_TEXT, wishOf } from '../sim/personality';
import { youthLine, youthNudge, youthOn, youthRating } from '../sim/youth';
import { gbp } from '../sim/money';
import { tripDays } from '../sim/projects';
import { NAMES } from '../sim/data';
import { assignmentError, watching } from '../sim/scout';
import { offerLimit, pauseError, promoteError, publicSignError, registerError, releaseBarsReturn, releaseError, renewError, retryDay, roundWage, wageDemand, windowOpen } from '../sim/market';
import { members } from '../sim/squad';
import { nextFixture } from '../sim/season';
import { inducted } from '../sim/legacy';
import { canBuy, leagueOf, sameMarket } from '../sim/leagues';
import { ovr } from '../sim/ratings';
import type { Person } from '../sim/types';
import { Portrait } from './art';
import { DevelopmentPlan } from './Plan';
import { CareerStory } from './Story';
import { PlayerInterest } from './Interest';
import { Header, Section, Stats, Tabs, useGame } from './common';
import { AdviceCard, CALL_WORD, Decision, MarketCard, ScoutRows } from './Watch';
import { ability, dateLabel, moneyEstimate, name, playerAge, seasonLabel } from './view';

/** A binding figure, to the penny: the short form would round a wage a manager is about to commit. */
const exact = (pence: number) => `£${(pence / 100).toLocaleString('en-GB')}`;
/** Ranges and prompts are longer than a single figure, so they are set smaller. */
const estimate = (range: [number, number] | undefined, per = '') =>
  <span className="est">{range ? (range[0] === range[1] ? `${gbp(range[0])}${per}` : `${gbp(range[0])}–${gbp(range[1])}${per}`) : 'Scout for an estimate'}</span>;

function Attributes({ person, only }: { person: Person; only?: number[] }) {
  const { s } = useGame();
  const a = ability(s, person);
  if (!a.attrs) return <p className="empty">Unknown. Send a scout to build a file.</p>;
  const fams = FAMILIES.filter((f) => (person.role === 'GK' ? f === 'K' || ROLE_WEIGHTS.GK[f] : f !== 'K'));
  return (
    <>
      {fams.map((f) => {
        const ids = FAMILY_SKILLS[f].filter((i) => !only || only.includes(i));
        if (!ids.length) return null;
        return (
          <Section key={f} title={FAMILY_NAMES[f]}>
            {ids.map((i) => (
              <div key={i} className="attr">
                <span>{SKILLS[i]}</span>
                <span className="bar"><i style={{ width: `${a.attrs![i]}%` }} /></span>
                <b>{a.own ? a.attrs![i] : `${Math.max(1, a.attrs![i] - a.attrWidth)}–${Math.min(99, a.attrs![i] + a.attrWidth)}`}</b>
              </div>
            ))}
          </Section>
        );
      })}
      {!a.own && <p className="meta pad">Ranges are your scout's estimate.</p>}
    </>
  );
}

const keySkills = (p: Person) => FAMILIES.filter((f) => ROLE_WEIGHTS[p.role][f]).sort((a, b) => ROLE_WEIGHTS[p.role][b] - ROLE_WEIGHTS[p.role][a])
  .slice(0, 3).flatMap((f) => FAMILY_SKILLS[f].slice(0, 2));

/** Academy seasons. A mark is shown only for matches played in your own academy. */
function AcademyRecord({ person }: { person: Person }) {
  const { s } = useGame();
  const lines = [...(person.youth ?? [])].sort((a, b) => b.season - a.season);
  const ownNow = person.clubId === s.userClub && person.squad === 'academy';
  if (!lines.length && !ownNow) return null;
  return (
    <Section title="Academy record">
      {lines.length > 0 && <table className="data tight">
        <thead><tr><th className="left">Season, club</th><th>Apps</th><th>Mins</th><th>G</th><th>A</th><th>Avg</th></tr></thead>
        <tbody>{lines.map((l, i) => <tr key={i}><td className="left">{seasonLabel(l.season)}<small className="under">{s.clubs[l.clubId].short}</small></td><td>{l.apps}</td><td>{l.minutes}</td><td>{l.goals}</td><td>{l.assists}</td><td>{l.clubId === s.userClub ? youthRating(l).toFixed(1) : '—'}</td></tr>)}</tbody>
      </table>}
      {!lines.length && <p className="empty">{youthOn(s) ? 'No academy matches yet.' : 'The academy competition starts next season.'}</p>}
    </Section>
  );
}

/** What this season's academy matches say about promotion. */
function FormNote({ person }: { person: Person }) {
  const { s } = useGame();
  if (!youthOn(s)) return <p className="meta">The academy competition starts next season.</p>;
  const nudge = youthNudge(s, person);
  return <p>{(youthLine(person, s.season)?.apps ?? 0) < YOUTH.minApps ? 'Too few matches to judge.'
    : nudge > 0.3 ? 'Academy form strengthens the case for promotion.'
      : nudge < -0.3 ? 'Academy form argues for waiting.'
        : 'Academy form: nothing decisive either way.'}</p>;
}

/** What one of your own players says they want, and any promise made to them. Never the traits behind it. */
function Wants({ person }: { person: Person }) {
  const { s, go } = useGame();
  if (!talksOn(s)) return null;
  const made = (s.pledges ?? []).filter((x) => x.personId === person.id && x.clubId === s.userClub);
  const open = made.find((x) => x.status === 'open');
  const past = made.filter((x) => x.status === 'kept' || x.status === 'broken').sort((a, b) => b.made - a.made);
  const waiting = s.stories.some((x) => x.type === 'talk' && x.personId === person.id && x.decision && !x.decision.chosen);
  const terms = (kind: string) => (kind === 'minutes' ? `${TALK.minutes} minutes in ${TALK.rounds} matches` : `promotion within ${TALK.rounds} matches`);
  const left = (n: number) => `${n} ${n === 1 ? 'match' : 'matches'} left`;
  return (
    <Section title="Player's wishes">
      <p className="pad"><b>What they want:</b> {WISH_TEXT[wishOf(s.seed, person)]}.</p>
      {waiting && <div className="card urgent"><p><b>They are waiting for your answer.</b></p><button className="secondary wide" onClick={() => go({ name: 'home' })}>Answer on Home</button></div>}
      {open && (
        <div className="card pledge">
          <p><b>Open promise: {terms(open.kind)}</b></p>
          {open.kind === 'minutes' ? <>
            <p>{open.minutes} of {TALK.minutes} minutes · {left(open.roundsLeft)}</p>
            <div className="bar" role="progressbar" aria-label="Promised minutes played" aria-valuemin={0} aria-valuemax={TALK.minutes} aria-valuenow={Math.min(open.minutes, TALK.minutes)}><i style={{ width: `${Math.min(100, (open.minutes / TALK.minutes) * 100)}%` }} /></div>
          </> : <p>{left(open.roundsLeft)} to promote them.</p>}
        </div>
      )}
      {past.length > 0 && <ul className="timeline">{past.map((x) => <li key={x.id}><b>{x.status === 'kept' ? '✓ Kept' : '✕ Broken'}</b> {terms(x.kind)} · made {dateLabel(x.made)}</li>)}</ul>}
    </Section>
  );
}

/** The last five matches this player actually played, read from the stored results. */
function LastFive({ person }: { person: Person }) {
  const { s, go } = useGame();
  const games = s.fixtures.flatMap((f) => {
    const m = f.result?.players.find((x) => x.personId === person.id && x.minutes > 0);
    return m ? [{ f, m }] : [];
  }).sort((a, b) => b.f.day - a.f.day).slice(0, 5);
  return (
    <Section title="Last five appearances">
      {games.length > 0 && <div className="row head"><span className="who">Match</span><span className="col">Min</span><span className="col">G</span></div>}
      {games.map(({ f, m }) => {
        const home = f.home === m.clubId;
        const r = f.result!;
        return (
          <button key={f.id} className="row" onClick={() => go({ name: 'match', id: f.id })}>
            <span className="who"><b>{home ? 'v' : 'at'} {s.clubs[home ? f.away : f.home].short} · {home ? r.home.goals : r.away.goals}–{home ? r.away.goals : r.home.goals}</b><small>{dateLabel(f.day)} · for {s.clubs[m.clubId].short}</small></span>
            <span className="col">{m.minutes}</span><span className="col">{m.goals}</span>
          </button>
        );
      })}
      {!games.length && <p className="empty">No appearances in the stored matches.</p>}
    </Section>
  );
}

function Career({ person }: { person: Person }) {
  const { s } = useGame();
  const abroad = !sameMarket(s, s.userClub, person);
  const lines = [...person.seasons].sort((a, b) => b.season - a.season);
  const moves = s.transfers.filter((t) => t.personId === person.id);
  // Clubs' own sales are priced at the seller's true threshold, so only deals the manager was party to show a fee.
  const ours = (t: { from: string | null; to: string | null }) => t.from === s.userClub || t.to === s.userClub;
  const report = s.dossiers[person.id]?.observations;
  // Your own club's places only. Anything small reads the same, so no figure hints at room to grow.
  const coaching = (s.coaching ?? []).filter((x) => x.personId === person.id && x.clubId === s.userClub && x.started).sort((a, b) => b.season - a.season);
  return (
    <>
      {s.leagues && <LastFive person={person} />}
      {coaching.length > 0 && (
        <Section title="Individual coaching">
          <ul className="timeline">{coaching.map((x) => <li key={x.season}><b>{seasonLabel(x.season)}</b> {x.bonus < 0.1 ? 'under +0.1' : `+${x.bonus.toFixed(1)}`} extra overall{x.season === s.season ? ' so far' : ''}</li>)}</ul>
        </Section>
      )}
      <Section title="Season by season (league)">
        <table className="data">
          <thead><tr><th className="left">Season</th><th className="left">Club</th><th>Apps</th><th>Mins</th><th>{person.role === 'GK' ? 'Sv' : 'G'}</th><th>{person.role === 'GK' ? 'CS' : 'A'}</th></tr></thead>
          <tbody>{lines.map((l) => <tr key={`${l.season}${l.clubId}`}><td className="left">{seasonLabel(l.season)}</td><td className="left">{s.clubs[l.clubId].short}{s.leagues && <small className="under">{s.leagues.find((x) => x.id === leagueOf(s, l.clubId))?.name ?? 'Domestic league'}</small>}</td><td>{l.apps}</td><td>{l.minutes}</td><td>{person.role === 'GK' ? l.saves : l.goals}</td><td>{person.role === 'GK' ? l.cleanSheets : l.assists}</td></tr>)}</tbody>
        </table>
        {!lines.length && <p className="empty">No senior appearances yet.</p>}
      </Section>
      <AcademyRecord person={person} />
      <CareerStory s={s} person={person} />
      {moves.length > 0 && <Section title="Moves"><ul className="timeline">{moves.map((t, i) => <li key={i}><b>{dateLabel(t.day)}</b> {t.from ? s.clubs[t.from].short : 'Unattached'} → {t.to ? s.clubs[t.to].short : 'Unattached'}{t.fee && !abroad ? (ours(t) ? ` · ${gbp(t.fee)}` : ' · fee undisclosed') : ''}</li>)}</ul></Section>}
      {report && report.length > 0 && (
        <Section title="Scouting file, original first">
          {report.map((o, i) => (
            <div key={i} className="note">
              <p className="meta">{dateLabel(o.day)} · {o.scout}{i === 0 ? ' · original report' : ''} · {o.minutes} minutes seen</p>
              <p>Current {o.current[0]}–{o.current[1]} · potential {o.potential[0]}–{o.potential[1]} · {Math.round(o.knowledge * 100)}% known</p>
              <p>{o.note}</p>
              {o.call && <p><b>Advised: {CALL_WORD[o.call]}</b></p>}
            </div>
          ))}
        </Section>
      )}
    </>
  );
}

export function Player({ id }: { id: string }) {
  const { s, act, go, tab } = useGame();
  const p = s.people[id];
  const mine = p.clubId === s.userClub;
  const retired = p.squad === 'retired' || p.squad === 'departed';
  const [view, setView] = tab(`player:${id}`, 'Overview');
  const d = s.dossiers[id];
  const a = ability(s, p);
  const years = playerAge(s, p);
  const club = p.clubId ? s.clubs[p.clubId] : null;
  // Both blank on purpose: the manager names the terms. A scout's range is offered as a hint, never filled in.
  const [fee, setFee] = useState('');
  const [wageText, setWageText] = useState('');
  const promise = s.promises.filter((x) => x.personId === id).at(-1);
  const debut = p.clubId ? p.debut[p.clubId] : undefined;
  // Someone else's price and unsigned wage come from the scouting report alone, never from true ability.
  const money = mine ? null : moneyEstimate(s, p);
  // wageDemand is only ever read for the manager's own players: it follows hidden ability.
  // Payroll follows hidden ability closely, so another club's actual wage is never printed, scouted or not.
  const wageShown: ReactNode = !mine ? estimate(money?.wage, '/wk') : `${gbp(p.contract ? p.contract.wage : roundWage(wageDemand(s, p)))}/wk`;
  const offer = Math.round(Number(fee) * 1e8);
  const typed = Math.round(Number(wageText) * 100);
  const wageOffer = typed > 0 ? typed : 0;
  // A turned-down wage stops talks for a while. The command reports no error for a trialist, so it is read here.
  const retry = retryDay(s, id);
  const pauseNote = useRef<HTMLDivElement>(null);
  const wasPaused = useRef(retry);
  useEffect(() => {
    if (retry !== null && wasPaused.current === null) pauseNote.current?.focus();
    wasPaused.current = retry;
  }, [retry]);
  // Signing, promoting or renewing swaps the buttons under the thumb: the second tap of a double tap must not press the new one.
  const standing = `${p.clubId}:${p.squad}:${p.contract?.until}`;
  const lastStanding = useRef(standing);
  const tap = useRef({ x: 0, y: 0 });
  const swapped = useRef({ x: 0, y: 0, at: 0 });
  useLayoutEffect(() => {
    if (lastStanding.current !== standing) swapped.current = { ...tap.current, at: Date.now() };
    lastStanding.current = standing;
  }, [standing]);
  const secondTap = (e: MouseEvent) => {
    const was = swapped.current;
    if (Date.now() - was.at < 500 && Math.hypot(e.clientX - was.x, e.clientY - was.y) < 24) e.stopPropagation();
    tap.current = { x: e.clientX, y: e.clientY };
  };
  const scout = s.scouts.find((x) => !s.assignments.some((y) => y.scoutId === x.id));
  const scoutError = scout ? assignmentError(s, scout.id, id, null) : 'Both scouts are busy';

  const incumbents = members(s, s.userClub, 'senior').filter((x) => x.role === p.role && x.id !== id).sort((x, y) => ovr(y) - ovr(x));
  const best = incumbents[0];
  // Playing abroad sets the scout's trip. Whether we can buy is separate: contracted seniors there can be bid for.
  const abroad = !sameMarket(s, s.userClub, p);
  // Temporary cover is never for sale, so abroad it gets no form either.
  const closed = !canBuy(s, s.userClub, p) || (abroad && !!p.temporary);
  // A purchase waiting for the window. Ordinary careers keep their own presentation.
  const waiting = s.leagues ? s.bids.find((b) => b.personId === id && b.buyer === s.userClub && b.status === 'agreed') : undefined;
  const unpicked = !!s.leagues && mine && p.squad === 'senior' && !s.delegation.lineup && !s.lineup.includes(id) && debut === undefined
    && s.transfers.some((t) => t.personId === id && t.to === s.userClub);
  const where = abroad ? s.leagues!.find((l) => l.id === p.league)!.region : NAMES[p.nat].region;

  const watch = watching(s);
  const passed = watch && d?.passed !== undefined;
  const call = !watch && !a.own && d?.estimate
    ? d.knowledge < 0.5 ? ['Watch again', 'Too little has been seen to judge.']
      : closed ? null
      : (d.estimate.potLow + d.estimate.potHigh) / 2 >= (best ? ovr(best) + 3 : 60) ? ['Sign', `Upside looks above your current ${p.role}.`]
        : ['Pass', `Unlikely to better your current ${p.role}.`]
    : null;

  const to = years <= 18 && members(s, s.userClub, 'academy').length < 12 ? 'academy' : 'senior';
  const trial = p.squad === 'pool' || p.squad === 'free';
  // Outside a window a senior trial can be agreed now; the money and wage are held until it settles.
  const queue = !windowOpen(s);
  // Buttons are greyed only for reasons that hold whatever the player would ask. The command checks the rest.
  const seniorError = trial ? publicSignError(s, s.userClub, p, 'senior', wageOffer) : null;
  const trialError = trial ? (to === 'academy' ? publicSignError(s, s.userClub, p, to) : seniorError) : null;
  const agreed = s.signings?.find((x) => x.personId === id && x.status === 'queued');

  // The dialog repeats the manager's own figures to the penny before anything is sent.
  const send = (command: Parameters<typeof act>[0]) => {
    // Cleared once sent, so a second tap meets a disabled button instead of repeating the offer.
    if (act(command)) { setFee(''); setWageText(''); }
  };
  const signSenior = () => {
    const terms = `${exact(p.cost ?? 0)} fee and ${exact(wageOffer)} a week. Contract: the season they join, then 2 more.`;
    const how = queue ? 'Agree now, to join when the window opens?' : 'Sign to the senior squad?';
    if (window.confirm(`${name(p)}: ${how}\n\nYou commit ${terms}`)) send({ type: 'signTrial', personId: id, to: 'senior', wage: wageOffer });
  };
  const bid = () => {
    if (window.confirm(`Offer for ${name(p)}?\n\nIf accepted you commit a ${exact(offer)} fee and ${exact(wageOffer)} a week. Contract: the season they join, then 3 more.`)) send({ type: 'bid', personId: id, fee: offer, wage: wageOffer });
  };
  const wageInput = (
    <label className="field">Weekly wage (£ per week)<input type="number" inputMode="numeric" min="0" step="50" value={wageText} onChange={(e) => setWageText(e.target.value)} /></label>
  );
  const wageHint = <p className="meta">{money ? `Your scout's report suggests ${money.wage[0] === money.wage[1] ? gbp(money.wage[0]) : `${gbp(money.wage[0])}–${gbp(money.wage[1])}`} a week.` : 'No report on their wage: the figure is your judgement. A scout can suggest a range.'}</p>;
  const refusal = retry !== null && (
    <div className="card urgent refusal" role="status" tabIndex={-1} ref={pauseNote}>
      <p><b>They turned down your terms.</b> They will talk again from {dateLabel(retry)} ({retry - s.day} {retry - s.day === 1 ? 'day' : 'days'}).</p>
    </div>
  );

  return (
    <>
      <Header title={mine ? 'Player' : retired ? 'Career' : 'Scout report'}>back</Header>
      <div className="identity" data-player={id}>
        <Portrait person={p} size={96} years={years} club={club} />
        <div>
          <h2>{name(p)}</h2>
          <p className="meta">{years} · {p.nat} · {p.foot}-footed</p>
          <p className="meta">{ROLE_NAMES[p.role]}{p.secondary.length ? ` / ${p.secondary.map((r) => ROLE_NAMES[r]).join(', ')}` : ''}</p>
          <p className="meta">{p.squad === 'departed' ? 'Left the game' : retired ? 'Retired' : club ? `${club.name}${p.squad === 'academy' ? ' academy' : ''}` : 'Unattached'}</p>
        </div>
      </div>
      <Tabs value={view} onChange={setView} items={['Overview', 'Attributes', 'Career']} />

      {view === 'Attributes' && <Attributes person={p} />}
      {view === 'Career' && <Career person={p} />}
      {view === 'Overview' && (
        <>
          {closed && !retired && <div className="card"><p><b>Cannot be signed from abroad.</b> You can scout and compare.</p></div>}
          {unpicked && <div className="card urgent"><p><b>Not in your lineup.</b> You pick the team, so they will not start unless you choose them.</p><button className="secondary wide" onClick={() => go({ name: 'squad' })}>Open Squad</button></div>}
          {watch && !mine && !retired && <AdviceCard person={p} closed={closed} />}
          {call && !retired && <div className="card"><p><b className="verdict">{call[0]}</b> {call[1]}</p></div>}
          {!retired && <Stats items={[[a.currentLabel, a.own ? 'Ability' : 'Current est.'], [a.potentialLabel, 'Potential range'],
            mine ? [`${Math.round(p.fitness)}%`, p.injuredUntil > s.day ? `Injured ${p.injuredUntil - s.day}d` : 'Fitness'] : [a.knowledge === null ? '—' : `${Math.round(a.knowledge * 100)}%`, 'Knowledge']]} />}
          {!retired && !closed && <Stats items={[
            ...(trial ? [[gbp(p.cost ?? 0), 'Trial fee'] as [ReactNode, string]] : mine ? [] : [[p.contract ? estimate(money?.price) : '—', 'Likely price'] as [ReactNode, string]]),
            [wageShown, mine && p.contract ? 'Wage' : p.contract ? 'Wage est.' : 'Senior wage est.'],
            [p.contract ? `S${p.contract.until + 1}` : '—', 'Contract to'],
          ]} />}
          {trial && s.rules < 11 && p.poolDeadline && <p className="warn pad">Another club may move after {dateLabel(p.poolDeadline)} ({p.poolDeadline - s.day} days){s.assignments.some((x) => x.personId === id && x.due > p.poolDeadline!) ? '. Your scout will not report in time.' : '.'}</p>}
          {!retired && a.attrs && <Attributes person={p} only={keySkills(p)} />}
          {!mine && p.temporary && <p className="meta pad"><b>Temporary cover.</b> Holds no squad place and cannot be bought.</p>}
          {watch && !mine && <MarketCard person={p} />}
          {d && !mine && <Section title="Scout notes"><ul className="notes"><li><b>Strength:</b> {d.strength}</li><li><b>Risk:</b> {d.risk}</li></ul></Section>}
          {!mine && !retired && best && a.current !== null && (
            <p className="meta pad">Your best {p.role}: {name(best)}, ability {Math.round(ovr(best))} against an estimated {a.current} here. <button className="link" onClick={() => go({ name: 'compare', id, other: best.id })}>Compare</button></p>
          )}
          {(mine || retired) && s.clubs && inducted(s, id, s.userClub) && <div className="card honour"><p>Member of the {s.clubs[s.userClub].short} Hall of Fame.</p></div>}

          {!retired && !mine && (
            <div className="actions" onClickCapture={secondTap}>
              <button className="secondary" onClick={() => act({ type: 'shortlist', personId: id })}>{d?.shortlisted && !passed ? 'Remove from shortlist' : 'Shortlist'}</button>
              {watch ? <ScoutRows person={p} where={where} /> : <>
                <button className="secondary" disabled={!!scoutError} onClick={() => act({ type: 'scout', scoutId: scout!.id, personId: id, region: null })}>{d ? 'Scout again' : 'Scout'} · {tripDays(s, s.userClub, where)} days · {gbp(MONEY.assignment)}</button>
                <p className="meta">{scoutError ?? `Report due ${dateLabel(s.day + tripDays(s, s.userClub, where))}.`}</p>
              </>}
              {!closed && <>
              {trial && agreed && <p className="meta">Agreed with {s.clubs[agreed.clubId].short}: joins when the window opens. {exact(agreed.fee)} and {exact(agreed.wage)} a week are set aside.</p>}
              {trial && !agreed && <>
                {to === 'senior' && <>{wageInput}{wageHint}</>}
                <button className="primary" disabled={!!trialError || (to === 'senior' && (!wageOffer || retry !== null))} onClick={() => (to === 'senior' ? signSenior() : act({ type: 'signTrial', personId: id, to }))}>{to === 'academy' ? 'Sign to academy' : queue ? 'Agree now, joins next window' : 'Sign to senior squad'} · {gbp(p.cost ?? 0)}</button>
                {trialError && <p className="warn">{trialError}</p>}
                {to === 'senior' && queue && !trialError && <p className="meta">Senior registration is closed. Agreeing now sets aside the fee, the wage you offer and a squad place.</p>}
                {to === 'academy' && <>{wageInput}{wageHint}</>}
                {to === 'academy' && <button className="secondary" disabled={!!seniorError || !wageOffer || retry !== null} onClick={signSenior}>{queue ? 'Agree senior contract for next window' : 'Sign straight to senior squad'}</button>}
                {to === 'academy' && seniorError && seniorError !== trialError && <p className="warn">{seniorError}</p>}
                {refusal}
              </>}
              {p.squad === 'senior' && waiting && <div className="card" role="status">
                <p><b>Agreed. Joins {s.clubs[s.userClub].name} when the window opens.</b></p>
                <p>{exact(waiting.fee)} fee and {exact(waiting.wage)} a week are set aside.</p>
              </div>}
              {p.squad === 'senior' && !waiting && <>
                <div className="terms">
                  <label className="field">Fee (£m)<input type="number" inputMode="decimal" min="0" step="0.1" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
                  {wageInput}
                </div>
                {wageHint}
                <p className="meta">Transfer money: {gbp(offerLimit(s, s.userClub, wageOffer))}{wageOffer ? ' with this wage' : ", before this player's wage"}. {windowOpen(s) ? 'The window is open.' : 'Agreed deals complete when the window opens.'}</p>
                <button className="primary" disabled={!(offer > 0 && wageOffer > 0) || retry !== null} onClick={bid}>{offer > 0 ? `Offer ${gbp(offer)}` : 'Make offer'}</button>
                {refusal}
                {s.bids.filter((b) => b.personId === id && b.buyer === s.userClub).slice(-1).map((b) => <p key={b.id} className="meta">Last offer: {b.status}. {b.reason}</p>)}
              </>}
              </>}
              {watch && <Decision person={p} />}
            </div>
          )}

          {!retired && !mine && <PlayerInterest person={p} />}

          {mine && (
            <>
              {/* Decisions first: the development plan below is long. */}
              <div className="actions" onClickCapture={secondTap}>
                {p.squad === 'academy' && <>
                  <FormNote person={p} />
                  <p className="meta">Promotion costs {gbp(roundWage(wageDemand(s, p)))} a week. First-team competition: {incumbents.slice(0, 3).map((x) => `${x.last} (${Math.round(ovr(x))})`).join(', ') || 'none'}. A promotion does not guarantee a start.</p>
                  <button className="primary" disabled={!!promoteError(s, p) || !!pauseError(s, id)} onClick={() => act({ type: 'promote', personId: id })}>Promote to senior squad</button>
                  {retry !== null && pauseError(s, id) ? <p className="warn">Turned down your terms. Promotion can be offered from {dateLabel(retry)} ({retry - s.day} {retry - s.day === 1 ? 'day' : 'days'}).</p>
                    : promoteError(s, p) && <p className="warn">{promoteError(s, p)}</p>}
                </>}
                {p.squad === 'senior' && !p.temporary && nextFixture(s) && <>
                  <button className="secondary" disabled={promise?.status === 'open'} onClick={() => act({ type: 'promise', personId: id })}>{promise?.status === 'open' ? 'Start promised for next match' : 'Promise a start next match'}</button>
                  {promise && promise.status !== 'open' && <p className="meta">Last promise {promise.status}.</p>}
                </>}
                {p.temporary && <>
                  <p className="meta"><b>Temporary cover.</b> Holds no squad place and leaves once your own players can field a side.</p>
                  <button className="secondary" disabled={!!registerError(s, p) || retry !== null} onClick={() => act({ type: 'register', personId: id })}>Register permanently · {gbp(roundWage(wageDemand(s, p)))}/wk</button>
                  {retry !== null ? <p className="meta">Turned down your terms. Talks reopen {dateLabel(retry)}.</p> : registerError(s, p) && <p className="meta">{registerError(s, p)}</p>}
                </>}
                {!p.temporary && p.squad === 'senior' && p.contract && p.contract.until <= s.season && <>
                  <button className="secondary" disabled={!!renewError(s, p)} onClick={() => act({ type: 'renew', personId: id })}>Renew two years · {gbp(roundWage(wageDemand(s, p)))}/wk</button>
                  <p className="meta">{renewError(s, p) ?? (s.delegation.contracts ? 'Staff will decide at season end unless you renew now.' : 'They leave at season end unless you renew.')}</p>
                </>}
                <button className="secondary" onClick={() => go({ name: 'compare', id, other: best?.id })}>Compare players</button>
                <button className="secondary" disabled={!!releaseError(s, p)} onClick={() => { if (window.confirm(`Release ${name(p)}? This cannot be undone.${releaseBarsReturn(s, p) ? ' They want to leave, and will not come back this season or next.' : ''}`)) act({ type: 'release', personId: id }); }}>Release</button>
              </div>
              <Wants person={p} />
              <Section title="Development">
                <p className="pad">{debut !== undefined ? (debut < 0 ? 'Senior debut came before this career.' : `Senior debut ${dateLabel(debut)}.`) : 'No senior debut yet.'} Trust {Math.round(p.trust)} · Confidence {Math.round(p.confidence)}</p>
              </Section>
              {(p.squad === 'senior' || p.squad === 'academy') && <DevelopmentPlan key={id} person={p} />}
            </>
          )}
        </>
      )}
    </>
  );
}

export function Compare({ id, other }: { id: string; other?: string }) {
  const { s } = useGame();
  const [b, setB] = useState(other ?? members(s, s.userClub, 'senior').find((p) => p.id !== id)!.id);
  const A = s.people[id], B = s.people[b];
  const x = ability(s, A), y = ability(s, B);
  // A player who is not yours is shown as the span the report supports, never as one figure.
  type Span = [number, number] | null;
  const overall = (p: Person, a: typeof x): Span => {
    const e = s.dossiers[p.id]?.estimate;
    return a.own ? [a.current!, a.current!] : e ? [e.low, e.high] : null;
  };
  const skill = (a: typeof x, i: number): Span => [Math.max(1, a.attrs![i] - a.attrWidth), Math.min(99, a.attrs![i] + a.attrWidth)];
  const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`;
  const shown = (v: Span) => (!v ? '—' : v[0] === v[1] ? `${v[0]}` : `${v[0]}–${v[1]}`);
  const gap = (a: Span, b: Span) => (!a || !b ? '—' : a[1] - b[0] === a[0] - b[1] ? signed(a[0] - b[1]) : `${signed(a[0] - b[1])} to ${signed(a[1] - b[0])}`);
  const row = (label: ReactNode, a: Span, b: Span, key?: number) => (
    <tr key={key}><td className="left">{label}</td><td>{shown(a)}</td><td>{shown(b)}</td><td>{gap(a, b)}</td></tr>
  );
  return (
    <>
      <Header title="Compare">back</Header>
      <div className="controls"><label>Against<select value={b} onChange={(e) => setB(e.target.value)}>{members(s, s.userClub).filter((p) => p.id !== id).map((p) => <option key={p.id} value={p.id}>{name(p)} ({p.role})</option>)}</select></label></div>
      <table className="data">
        <thead><tr><th className="left">Skill</th><th>{A.last}{x.own ? '' : ' (est.)'}</th><th>{B.last}{y.own ? '' : ' (est.)'}</th><th>Gap</th></tr></thead>
        <tbody>
          {row(<b>Ability</b>, overall(A, x), overall(B, y))}
          {x.attrs && y.attrs && keySkills(B).concat(keySkills(A)).filter((v, i, all) => all.indexOf(v) === i)
            .map((i) => row(SKILLS[i], skill(x, i), skill(y, i), i))}
        </tbody>
      </table>
      {!x.attrs && <p className="empty">No attribute estimates for {A.last} yet.</p>}
      {(!x.own || !y.own) && <p className="meta pad">Ranges are your scout's estimate. The gap spans what they allow.</p>}
    </>
  );
}
