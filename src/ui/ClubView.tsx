// Another league's club: what happened on the pitch and who plays there. No ability figures on this screen.
import { leagueOf } from '../sim/leagues';
import { members } from '../sim/squad';
import type { Person } from '../sim/types';
import { Crest } from './art';
import { ClubInterest } from './Interest';
import { ClubHistory } from './World';
import { Header, PlayerRow, Section, useGame } from './common';
import { dateLabel, leftThisSeason, playerAge, seasonLabel } from './view';

export function ClubView({ id }: { id: string }) {
  const { s, go, tab } = useGame();
  const [sort, setSort] = tab(`club-view:${id}`, 'name');
  const club = s.clubs[id];
  const league = s.leagues?.find((l) => l.id === leagueOf(s, id));
  const results = s.fixtures.filter((f) => f.season === s.season && f.result && (f.home === id || f.away === id)).sort((a, b) => b.day - a.day);
  const line = (p: Person) => p.seasons.find((l) => l.season === s.season && l.clubId === id);
  const byName = (a: Person, b: Person) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first) || a.id.localeCompare(b.id);
  const list = (squad: 'senior' | 'academy') => members(s, id, squad)
    .sort((a, b) => (sort === 'minutes' ? (line(b)?.minutes ?? 0) - (line(a)?.minutes ?? 0) : 0) || byName(a, b));
  const left = leftThisSeason(s, id).sort(byName);
  const head = <div className="row head"><span className="who">Player</span><span className="col">Apps</span><span className="col">Mins</span><span className="col">Goals</span></div>;
  const row = (p: Person, sub: string) => <PlayerRow key={p.id} person={p} sub={sub} cols={[line(p)?.apps ?? 0, line(p)?.minutes ?? 0, line(p)?.goals ?? 0]} />;
  return (
    <>
      <Header title={club.name} sub={`${league ? `${league.name} · ` : ''}${seasonLabel(s.season)} · league`}>back</Header>
      <Section title="Results" action={<Crest club={club} size={28} />}>
        {results.map((f) => (
          <button key={f.id} className="row" onClick={() => go({ name: 'match', id: f.id })}>
            <span className="who"><b>{s.clubs[f.home].short} {f.result!.home.goals}–{f.result!.away.goals} {s.clubs[f.away].short}</b><small>Round {f.round + 1} · {dateLabel(f.day)} · match report</small></span>
            <span aria-hidden="true">›</span>
          </button>
        ))}
        {!results.length && <p className="empty">No matches played this season.</p>}
      </Section>
      <ClubInterest clubId={id} />
      <ClubHistory clubId={id} />
      <div className="controls"><label>Sort players by<select value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">Name</option><option value="minutes">Minutes played</option></select></label></div>
      {(['senior', 'academy'] as const).map((squad) => (
        <Section key={squad} title={squad === 'senior' ? 'Senior squad' : 'Academy'}>
          {head}
          {list(squad).map((p) => row(p, `Age ${playerAge(s, p)} · ${p.role}`))}
          {!list(squad).length && <p className="empty">No players.</p>}
        </Section>
      ))}
      {left.length > 0 && (
        <Section title="Left this season">
          {head}
          {left.map((p) => row(p, p.clubId ? `Now at ${s.clubs[p.clubId].short}` : 'No longer at a club'))}
        </Section>
      )}
    </>
  );
}
