// The league's memory: who won, who holds the records and how each club has fared.
import { useMemo } from 'react';
import { closestRival, eras, honours, leaders, plaques, rollOfHonour, seasonBest, type Stat } from '../sim/world';
import { tier } from '../sim/legacy';
import { DOMESTIC, leagueOf } from '../sim/leagues';
import { Crest } from './art';
import { Header, PlayerRow, Section, Stats, Tabs, useGame } from './common';
import { ordinal, seasonLabel } from './view';

const STATS: [Stat, string][] = [['goals', 'Goals'], ['assists', 'Assists'], ['apps', 'Appearances'], ['cleanSheets', 'Goalkeeper clean sheets']];

function Records({ clubId, limit }: { clubId?: string; limit: number }) {
  const { s } = useGame();
  const lists = useMemo(() => STATS.map(([stat, title]) => ({ stat, title, rows: leaders(s, stat, clubId, limit) })), [s, clubId, limit]);
  return <>{lists.map(({ stat, title, rows }) => (
    <Section key={stat} title={`${title}, all time`}>
      {rows.map((x) => <PlayerRow key={x.person.id} person={x.person} sub={`${x.clubs.map((c) => s.clubs[c].short).join(', ')}${x.active ? ' · still playing' : ''}`} cols={[x.total]} />)}
      {!rows.length && <p className="empty">Nothing recorded yet.</p>}
    </Section>
  ))}</>;
}

function Plaques({ clubId }: { clubId?: string }) {
  const { s } = useGame();
  const list = plaques(s, clubId);
  return (
    <Section title="Hall of Fame">
      {list.slice(0, 20).map((i) => <PlayerRow key={i.id} person={s.people[i.personId]} sub={`${s.clubs[i.clubId].short} · ${tier(i.score.total)} · ${i.snapshot.apps} apps, ${i.snapshot.goals} goals`} />)}
      {!list.length && <p className="empty">Nobody has been voted in yet.</p>}
    </Section>
  );
}

export function WorldPage() {
  const { s, go, tab } = useGame();
  const [view, setView] = tab('world', 'Honours');
  const roll = useMemo(() => rollOfHonour(s), [s]);
  const best = useMemo(() => ({ goals: seasonBest(s, 'goals'), assists: seasonBest(s, 'assists') }), [s]);
  const notable = eras(s);
  return (
    <>
      <Header title="League history" sub={`${s.history.length} ${s.history.length === 1 ? 'season' : 'seasons'} complete`}>back</Header>
      <Tabs value={view} onChange={setView} items={['Honours', 'Records', 'Legends']} />
      {view === 'Honours' && <>
        {notable.length > 0 && <Section title="The story so far"><ul className="notes">{notable.map((x) => <li key={x}>{x}</li>)}</ul></Section>}
        <Section title="Roll of honour">
          <table className="data">
            <thead><tr><th className="left">Club</th><th>Titles</th><th>2nd</th><th>Avg place</th></tr></thead>
            <tbody>{roll.map((h) => (
              <tr key={h.clubId} className={h.clubId === s.userClub ? 'active' : ''}>
                <td className="left"><button className="club-cell club-link" aria-label={`${s.clubs[h.clubId].name}: honours and history`} onClick={() => go({ name: 'club-history', id: h.clubId })}><Crest club={s.clubs[h.clubId]} size={20} /><span>{s.clubs[h.clubId].short}</span></button></td>
                <td><b>{h.titles.length}</b></td><td>{h.runnerUp}</td><td>{h.average?.toFixed(1) ?? '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </Section>
        <Section title="Champions by season">
          <ul className="timeline">{[...s.history].reverse().map((h) => <li key={h.season}><b>{seasonLabel(h.season)}</b> {s.clubs[h.champion].short}{h.topScorer ? ` · top scorer ${s.people[h.topScorer.personId].last}, ${h.topScorer.goals}` : ''}</li>)}</ul>
          {!s.history.length && <p className="empty">Champions appear here after a full season.</p>}
        </Section>
      </>}
      {view === 'Records' && <>
        {(best.goals || best.assists) && <Section title="Best single season">
          {best.goals && <PlayerRow person={best.goals.person} sub={`Goals · ${seasonLabel(best.goals.season)} · ${best.goals.clubs.map((c) => s.clubs[c].short).join(', ')}`} cols={[best.goals.total]} />}
          {best.assists && <PlayerRow person={best.assists.person} sub={`Assists · ${seasonLabel(best.assists.season)} · ${best.assists.clubs.map((c) => s.clubs[c].short).join(', ')}`} cols={[best.assists.total]} />}
        </Section>}
        <p className="meta pad">League matches since this career began.</p>
        <Records limit={5} />
      </>}
      {view === 'Legends' && <Plaques />}
    </>
  );
}

export function ClubHistoryPage({ id }: { id: string }) {
  const { s } = useGame();
  return <><Header title={s.clubs[id].name} sub="Honours and records">back</Header><ClubHistory clubId={id} full /><Records clubId={id} limit={5} /></>;
}

/** One club's past, for any page about it. */
export function ClubHistory({ clubId, full }: { clubId: string; /** The page lists the records in full below. */ full?: boolean }) {
  const { s } = useGame();
  const h = useMemo(() => honours(s, clubId), [s, clubId]);
  const rival = closestRival(s, clubId);
  const top = useMemo(() => (['goals', 'apps'] as const).map((stat) => ({ stat, row: leaders(s, stat, clubId, 1)[0] })), [s, clubId]);
  return (
    <>
      <Section title="Honours and history">
        <Stats items={[[h.titles.length, 'League titles'], [h.best ? ordinal(h.best) : '—', 'Best finish'], [h.awards + h.youthAwards, 'Player awards']]} />
        {h.finishes.length > 0 && <p className="pad">Last finishes, newest first: {h.finishes.slice(-8).reverse().map((x) => ordinal(x.rank)).join(', ')}.</p>}
        {h.titles.length > 0 && <p className="pad">Champions in {h.titles.length > 8 ? 'most recently ' : ''}{h.titles.slice(-8).map((x) => seasonLabel(x).toLowerCase()).join(', ')}.</p>}
        {rival && <p className="pad">Closest rivals: {s.clubs[rival.clubId].name}, next to them in the table in {rival.adjacent} of {rival.seasons} seasons and below them in {rival.above}.</p>}
        {!h.finishes.length && <p className="empty">Their record starts after a full season.</p>}
        {!full && top.map(({ stat, row }) => row && <PlayerRow key={stat} person={row.person} sub={stat === 'goals' ? 'Most league goals for the club' : 'Most league appearances for the club'} cols={[row.total]} />)}
      </Section>
      {leagueOf(s, clubId) === DOMESTIC && plaques(s, clubId).length > 0 && <Plaques clubId={clubId} />}
    </>
  );
}
