// A club's page: what happened on the pitch and who plays there. No ability figures on this screen.
import { DOMESTIC, leagueOf } from '../sim/leagues';
import { members } from '../sim/squad';
import type { Person } from '../sim/types';
import { Crest } from './art';
import { ClubInterest } from './Interest';
import { ClubHistory } from './World';
import { Header, PlayerRow, RowHead, Section, useGame } from './common';
import { dateLabel, leftThisSeason, playerAge, seasonLabel } from './view';

const FIGURES = ['Apps', 'Mins', 'Goals'];

export function ClubView({ id }: { id: string }) {
  const { s, go, tab } = useGame();
  const [sort, setSort] = tab(`club-view:${id}`, 'name');
  const club = s.clubs[id];
  const league = s.leagues?.find((l) => l.id === leagueOf(s, id));
  const results = s.fixtures.filter((f) => f.season === s.season && f.result && (f.home === id || f.away === id)).sort((a, b) => b.day - a.day);
  const mine = id === s.userClub;
  const fixtures = s.fixtures.filter((f) => f.season === s.season && !f.result && (f.home === id || f.away === id)).sort((a, b) => a.day - b.day);
  // A rival's academy in your own league has never been listed: finding those players is what scouts are for.
  const squads = mine ? [] : leagueOf(s, id) === DOMESTIC ? ['senior'] as const : ['senior', 'academy'] as const;
  const line = (p: Person) => p.seasons.find((l) => l.season === s.season && l.clubId === id);
  const byName = (a: Person, b: Person) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first) || a.id.localeCompare(b.id);
  const list = (squad: 'senior' | 'academy') => members(s, id, squad)
    .sort((a, b) => (sort === 'minutes' ? (line(b)?.minutes ?? 0) - (line(a)?.minutes ?? 0) : 0) || byName(a, b));
  // In your own league only those who played for them are named: a quiet release is for scouts to notice.
  const left = leftThisSeason(s, id).filter((p) => leagueOf(s, id) !== DOMESTIC || (line(p)?.apps ?? 0) > 0).sort(byName);
  const head = <RowHead heads={FIGURES} />;
  const row = (p: Person, sub: string) => <PlayerRow key={p.id} person={p} sub={sub} cols={[line(p)?.apps ?? 0, line(p)?.minutes ?? 0, line(p)?.goals ?? 0]} heads={FIGURES} />;
  return (
    <>
      <Header title={club.name} sub={`${league ? `${league.name} · ` : ''}${seasonLabel(s.season)} · league`}>back</Header>
      <Section title="Results" action={<Crest club={club} size={28} />}>
        {results.map((f) => {
          // Between two rivals in your league only the score is given: player marks there would be free scouting.
          const report = leagueOf(s, id) !== DOMESTIC || f.home === s.userClub || f.away === s.userClub;
          const text = <span className="who"><b>{s.clubs[f.home].short} {f.result!.home.goals}–{f.result!.away.goals} {s.clubs[f.away].short}</b><small>Round {f.round + 1} · {dateLabel(f.day)}{report ? ' · match report' : ''}</small></span>;
          return report ? <button key={f.id} className="row" onClick={() => go({ name: 'match', id: f.id })}>{text}<span aria-hidden="true">›</span></button> : <div key={f.id} className="row">{text}</div>;
        })}
        {!results.length && <p className="empty">No matches played this season.</p>}
      </Section>
      {fixtures.length > 0 && (
        <Section title="Fixtures">
          {fixtures.map((f) => (
            <div key={f.id} className="row">
              <span className="who"><b>{f.home === id ? 'v' : 'at'} {s.clubs[f.home === id ? f.away : f.home].short}</b><small>Round {f.round + 1} · {dateLabel(f.day)}</small></span>
            </div>
          ))}
        </Section>
      )}
      {mine ? <div className="actions"><button className="secondary" onClick={() => go({ name: 'squad' })}>Open Squad</button></div> : <ClubInterest clubId={id} />}
      <ClubHistory clubId={id} />
      {!mine && <div className="controls"><label>Sort players by<select value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">Name</option><option value="minutes">Minutes played</option></select></label></div>}
      {squads.map((squad) => (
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
