import { useEffect, useRef, useState } from 'react';
import { REGIONS } from '../sim/data';
import { project, projectQuote } from '../sim/projects';
import { commitments, gbp, payroll, spendable } from '../sim/money';
import { COACHING, MONEY, PROJECTS, type ProjectKind } from '../sim/rules';
import { avg } from '../sim/media';
import { benefit, boostsFor, clubsOf, inducted, legacyScore, tier } from '../sim/legacy';
import { SKILLS } from '../sim/rules';
import { Portrait } from './art';
import { Header, PlayerRow, Section, Stats, Tabs, useGame } from './common';
import { FinanceOutlook } from './Finances';
import { dateLabel, ordinal, playerAge, seasonLabel, seasonMoney, shortName } from './view';

function HallOfFame() {
  const { s, act, go, tab } = useGame();
  const [, setAcademyView] = tab('academy', 'Prospects');
  const mine = s.inductions.filter((i) => i.clubId === s.userClub);
  const boosts = boostsFor(s, s.userClub);
  const retired = Object.values(s.people).filter((p) => p.squad === 'retired' && clubsOf(p).includes(s.userClub) && !inducted(s, p.id, s.userClub))
    .map((p) => ({ p, score: legacyScore(s, p, s.userClub).total })).sort((a, b) => b.score - a.score).slice(0, 8);
  return (
    <>
      {!mine.length && (
        <div className="card honour">
          <p><b>No plaques yet.</b> When one of your players retires, a five-member panel reviews their service, performances, trophies, defining moments, awards, supporter bond, academy time and leadership. Three yes votes induct them.</p>
        </div>
      )}
      {mine.map((i) => {
        const p = s.people[i.personId];
        return (
          <article key={i.id} className="plaque">
            <p className="eyebrow">Hall of Fame</p>
            <Portrait person={p} size={96} years={i.snapshot.age} club={s.clubs[s.userClub]} />
            <h2>{i.snapshot.name}</h2>
            <p className="meta">{seasonLabel(i.snapshot.from)} to {seasonLabel(i.snapshot.to)} · {tier(i.score.total)}</p>
            <Stats items={[[i.snapshot.apps, 'Apps'], [i.snapshot.goals, 'Goals'], [i.snapshot.assists, 'Assists']]} />
            <Stats items={[[i.snapshot.titles, 'League titles'], [i.snapshot.awards, 'Awards'], [Math.round(i.score.total), 'Legacy score']]} />
            <ul className="notes">{i.votes.map((v) => <li key={v.member}>{v.yes ? '✓' : '✗'} {v.member}: {v.why}</li>)}</ul>
            <ul className="timeline">{s.milestones.filter((m) => m.personId === p.id && m.clubId === s.userClub && m.type !== 'title').slice(-6).map((m) => <li key={m.id}><b>{dateLabel(m.day)}</b> {m.text}</li>)}</ul>
            <p><b>Academy {SKILLS[i.skill].toLowerCase()} +{((boosts[i.skill] ?? 0) * 100).toFixed(2).replace(/\.?0+$/, '')}%</b> on future training gains. Cap {(benefit(1000) * 100).toFixed(0)}%.</p>
            <button className="primary" onClick={() => go({ name: 'player', id: p.id })}>View career</button>
          </article>
        );
      })}
      <button className="link pad" onClick={() => { setAcademyView('Alumni'); go({ name: 'academy' }); }}>Follow your academy graduates in Academy &gt; Alumni</button>
      {retired.length > 0 && (
        <Section title="Retired, not yet honoured">
          {retired.map(({ p, score }) => {
            const nom = s.nominations.find((n) => n.personId === p.id && n.clubId === s.userClub);
            return (
              <div key={p.id} className="found">
                <PlayerRow person={p} sub={`Age ${playerAge(s, p)} · ${tier(score)} · score ${Math.round(score)}`} cols={[<span aria-hidden="true">›</span>]} />
                <div className="follow">
                {nom && <p className="meta">{nom.lastVote.join(' · ')}</p>}
                {!s.done[`vote:${p.id}:${s.userClub}:${s.season}`] && <button className="secondary wide" onClick={() => act({ type: 'nominate', personId: p.id })}>Nominate {shortName(p)} to the panel</button>}
                </div>
              </div>
            );
          })}
        </Section>
      )}
    </>
  );
}

const PLACES = `${COACHING.places} named academy places a season, each +${COACHING.bonus * 100}% on earned training growth, at most +${COACHING.cap} overall. Ceilings unchanged, no senior benefit.`;

/** Before rules 3 an old career still has the squad-wide boost until its next season. */
// To the pound: a small price must still visibly change the balance.
const exact = (pence: number) => `${pence < 0 ? '-' : ''}£${Math.round(Math.abs(pence) / 100).toLocaleString('en-GB')}`;
const effect = (kind: ProjectKind, rules: number) => kind === 'desk' ? `Scout reports in that region arrive one day sooner, same uncertainty.${rules >= 4 ? ' Twice a season a local contact passes on one name, if anyone there is still unseen.' : ''}`
  : rules >= 3 ? `${PLACES} Choose them in Academy. Counts from the next round of training.`
    : `This season: +${PROJECTS.coaching.boost} coaching for every academy player, from the next round of training. From next season it becomes ${PLACES}`;

function Projects() {
  const { s, act } = useGame();
  const [region, setRegion] = useState<string>(REGIONS[0]);
  const [confirm, setConfirm] = useState<ProjectKind | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const reviews = useRef<Partial<Record<ProjectKind, HTMLButtonElement | null>>>({});
  const openedAt = useRef(0);
  const cancelled = useRef<ProjectKind | null>(null);
  useEffect(() => {
    if (confirm) panel.current?.focus();
    else if (cancelled.current) { reviews.current[cancelled.current]?.focus(); cancelled.current = null; }
  }, [confirm]);
  const cash = s.clubs[s.userClub].cash;

  return (
    <>
      <p className="pad">Optional, and keeping the money is always a sound choice. One project a season, each only once.</p>
      <p className="meta pad">A project does not reduce the board's transfer allowance, but it does spend cash, so less may be available for transfers.</p>
      {(Object.keys(PROJECTS) as ProjectKind[]).map((kind) => {
        const { name, price } = PROJECTS[kind];
        const built = project(s, s.userClub, kind);
        const where = kind === 'desk' ? region : null;
        const q = projectQuote(s, s.userClub, kind, where);
        const label = kind === 'desk' ? `${name}, ${region}` : name;
        return (
          <Section key={kind} title={name}>
            <p className="pad">{effect(kind, s.rules)}</p>
            {built ? (
              <p className="pad"><b>✓ Built</b> · {seasonLabel(built.season)}{built.region ? ` · ${built.region}` : ''}</p>
            ) : confirm === kind ? (
              <div ref={panel} tabIndex={-1} role="group" aria-label={`Confirm ${label}`} className="card urgent">
                <p><b>Build {label} for {gbp(price)}?</b></p>
                <table className="data"><tbody>
                  <tr><td className="left">Cash now</td><td>{exact(cash)}</td></tr>
                  <tr><td className="left">Price</td><td>{exact(price)}</td></tr>
                  <tr><td className="left">Stays in the bank</td><td>{exact(q.reserve + q.remaining)}</td></tr>
                  <tr><td className="left">of which reserve</td><td>{gbp(q.reserve)}</td></tr>
                  <tr><td className="left">of which spare</td><td>{gbp(q.remaining)}</td></tr>
                </tbody></table>
                {q.error && <p className="warn">{q.error}</p>}
                <div className="actions flush">
                  <button className="secondary" onClick={() => { cancelled.current = kind; setConfirm(null); }}>Keep the money</button>
                  <button className="primary" disabled={!!q.error} onClick={() => {
                    if (Date.now() - openedAt.current < 500) return; // second tap of a double tap
                    if (act({ type: 'project', kind, ...(where ? { region: where } : {}) })) setConfirm(null);
                  }}>Spend {gbp(price)}</button>
                </div>
              </div>
            ) : (
              <>
                {kind === 'desk' && <div className="controls"><label>Desk region<select value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></label></div>}
                <Stats items={[[gbp(price), 'Price'], [gbp(q.reserve), 'Reserve'], [gbp(Math.abs(q.remaining)), q.remaining < 0 ? 'Short by' : 'Spare after']]} />
                <div className="actions">
                  <button ref={(el) => { reviews.current[kind] = el; }} className="secondary" disabled={!!q.error} onClick={() => { openedAt.current = Date.now(); setConfirm(kind); }}>Review {name.toLowerCase()}</button>
                  {q.error && <p className="warn">{q.error}</p>}
                </div>
              </>
            )}
          </Section>
        );
      })}
      <p className="meta pad">Reserve is money that must stay in the bank to cover wages and running costs. Spare is cash above it.</p>
    </>
  );
}

export function Club() {
  const { s, go, tab } = useGame();
  const [view, setView] = tab('club', 'Legacy');
  const c = s.clubs[s.userClub];
  const money = spendable(s, s.userClub);
  const flow = seasonMoney(s);
  const leaders = (stat: 'apps' | 'goals' | 'assists') => Object.values(s.people)
    .map((p) => ({ p, v: p.seasons.filter((l) => l.clubId === s.userClub).reduce((t, l) => t + l[stat], 0) }))
    .filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 5);
  return (
    <>
      <Header title="Club" sub={c.name}><button className="secondary" onClick={() => go({ name: 'settings' })}>Settings</button></Header>
      <Tabs value={view} onChange={setView} items={['Legacy', 'Records', 'Finances', 'Projects', 'History']} />
      {view === 'Legacy' && <HallOfFame />}
      {view === 'Records' && (['apps', 'goals', 'assists'] as const).map((stat) => (
        <Section key={stat} title={`Most ${stat === 'apps' ? 'appearances' : stat} (league)`}>
          {leaders(stat).map(({ p, v }) => <PlayerRow key={p.id} person={p} cols={[v]} />)}
          {!leaders(stat).length && <p className="empty">Play a match to start the record books.</p>}
        </Section>
      ))}
      {view === 'Finances' && <>
        <Stats items={[[gbp(c.cash), 'Cash'], [gbp(money.fee), 'Transfer money'], [gbp(c.board), 'Board allowance']]} />
        <Stats items={[[gbp(payroll(s, s.userClub)), 'Weekly wages'], [gbp(MONEY.wageCap), 'Wage cap'], [`${Math.round(avg(c.reach))}`, 'Club reach']]} />
        {commitments(s, s.userClub).places > 0 && <p className="meta pad">Set aside for agreed deals: {gbp(commitments(s, s.userClub).fees)} in fees and {gbp(commitments(s, s.userClub).wages)} a week. Paid only when each deal completes.</p>}
        <Section title="This season">
          {flow.rows.length > 0 && <table className="data"><tbody>
            {flow.rows.map(([k, v]) => <tr key={k}><td className="left">{k}</td><td>{v > 0 ? '+' : ''}{gbp(v)}</td></tr>)}
            <tr className="total"><td className="left"><b>Net this season</b></td><td><b>{flow.net > 0 ? '+' : ''}{gbp(flow.net)}</b></td></tr>
          </tbody></table>}
          {!flow.rows.length && <p className="empty">No money has moved yet this season.</p>}
          <p className="meta pad">Transfer money keeps eight weeks of wages and running costs in reserve. Sponsorship multiplier ×{c.sponsor.toFixed(3)}.</p>
        </Section>
        <FinanceOutlook />
      </>}
      {view === 'Projects' && <Projects />}
      {view === 'History' && <>
        <button className="link pad" onClick={() => go({ name: 'world' })}>League history: honours, records and legends</button>
        {[...s.history].reverse().map((h) => (
          <Section key={h.season} title={seasonLabel(h.season)}>
            <ul className="notes">
              <li>Champions: {s.clubs[h.champion].short}. You: {ordinal(h.userRank)}.</li>
              {h.topScorer && <li>Top scorer: {s.people[h.topScorer.personId].first} {s.people[h.topScorer.personId].last} ({h.topScorer.goals})</li>}
              <li>{h.surprise}</li><li>{h.decision}</li>
            </ul>
            {s.awards.filter((a) => a.season === h.season && !a.competition).map((a) => <button key={a.id} className="link pad" onClick={() => go({ name: 'award', id: a.id })}>{a.kind === 'youth' ? 'Young player' : 'Player'} award vote</button>)}
          </Section>
        ))}
        {!s.history.length && <p className="empty">Finish a season to start the history.</p>}
      </>}
    </>
  );
}
