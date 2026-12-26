import { commitments, gbp, payroll, spendable } from '../sim/money';
import { MONEY } from '../sim/rules';
import { avg } from '../sim/media';
import { benefit, boostsFor, clubsOf, inducted, legacyScore, tier } from '../sim/legacy';
import { SKILLS } from '../sim/rules';
import { Portrait } from './art';
import { Header, PlayerRow, Section, Stats, Tabs, useGame } from './common';
import { dateLabel, ordinal, playerAge, seasonLabel } from './view';

function HallOfFame() {
  const { s, act, go } = useGame();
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
      {retired.length > 0 && (
        <Section title="Retired, not yet honoured">
          {retired.map(({ p, score }) => {
            const nom = s.nominations.find((n) => n.personId === p.id && n.clubId === s.userClub);
            return (
              <div key={p.id}>
                <PlayerRow person={p} sub={`${tier(score)} · score ${Math.round(score)}`} cols={[playerAge(s, p)]} />
                {nom && <p className="meta pad">{nom.lastVote.join(' · ')}</p>}
                {!s.done[`vote:${p.id}:${s.userClub}:${s.season}`] && <button className="link pad" onClick={() => act({ type: 'nominate', personId: p.id })}>Nominate to the panel</button>}
              </div>
            );
          })}
        </Section>
      )}
    </>
  );
}

export function Club() {
  const { s, go, tab } = useGame();
  const [view, setView] = tab('club', 'Legacy');
  const c = s.clubs[s.userClub];
  const money = spendable(s, s.userClub);
  const byKind = s.txns.filter((t) => t.clubId === s.userClub && t.day >= s.season * 364).reduce<Record<string, number>>((m, t) => ({ ...m, [t.kind]: (m[t.kind] ?? 0) + t.amount }), {});
  const leaders = (stat: 'apps' | 'goals' | 'assists') => Object.values(s.people)
    .map((p) => ({ p, v: p.seasons.filter((l) => l.clubId === s.userClub).reduce((t, l) => t + l[stat], 0) }))
    .filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 5);
  return (
    <>
      <Header title="Club" sub={c.name}><button className="secondary" onClick={() => go({ name: 'settings' })}>Settings</button></Header>
      <Tabs value={view} onChange={setView} items={['Legacy', 'Records', 'Finances', 'History']} />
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
          <table className="data"><tbody>{Object.entries(byKind).map(([k, v]) => <tr key={k}><td className="left">{k}</td><td>{gbp(v)}</td></tr>)}</tbody></table>
          {!Object.keys(byKind).length && <p className="empty">No money has moved yet this season.</p>}
          <p className="meta pad">Transfer money keeps eight weeks of wages and running costs in reserve. Sponsorship multiplier ×{c.sponsor.toFixed(3)}.</p>
        </Section>
      </>}
      {view === 'History' && <>
        {[...s.history].reverse().map((h) => (
          <Section key={h.season} title={seasonLabel(h.season)}>
            <ul className="notes">
              <li>Champions: {s.clubs[h.champion].short}. You: {ordinal(h.userRank)}.</li>
              {h.topScorer && <li>Top scorer: {s.people[h.topScorer.personId].first} {s.people[h.topScorer.personId].last} ({h.topScorer.goals})</li>}
              <li>{h.surprise}</li><li>{h.decision}</li>
            </ul>
            {s.awards.filter((a) => a.season === h.season).map((a) => <button key={a.id} className="link pad" onClick={() => go({ name: 'award', id: a.id })}>{a.kind === 'youth' ? 'Young player' : 'Player'} award vote</button>)}
          </Section>
        ))}
        {!s.history.length && <p className="empty">Finish a season to start the history.</p>}
      </>}
    </>
  );
}
