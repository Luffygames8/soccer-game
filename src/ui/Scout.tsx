import { useState } from 'react';
import { REGIONS } from '../sim/data';
import { assignmentError } from '../sim/scout';
import { gbp } from '../sim/money';
import { MONEY } from '../sim/rules';
import { tripDays } from '../sim/projects';
import { members } from '../sim/squad';
import { Header, PlayerRow, Section, Tabs, useGame } from './common';
import { ability, dateLabel, playerAge } from './view';

export function Scout() {
  const { s, act, tab } = useGame();
  const [view, setView] = tab('scout', 'Prospects');
  const [region, setRegion] = useState<string>(REGIONS[0]);
  const known = Object.values(s.dossiers).map((d) => ({ d, p: s.people[d.personId] }))
    .filter(({ p }) => p.clubId !== s.userClub && p.squad !== 'retired' && p.squad !== 'departed')
    .filter(({ d, p }) => (view === 'Shortlist' ? d.shortlisted : view === 'League' ? p.squad === 'senior' : p.squad !== 'senior'))
    .sort((a, b) => (b.d.estimate?.current ?? -1) - (a.d.estimate?.current ?? -1) || a.p.id.localeCompare(b.p.id));
  const league = view === 'League' ? Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== s.userClub && !s.dossiers[p.id])
    .sort((a, b) => a.clubId!.localeCompare(b.clubId!) || a.last.localeCompare(b.last)) : [];

  return (
    <>
      <Header title="Scout" sub={`${gbp(MONEY.assignment)} per assignment · ${tripDays(s, s.userClub, region)} days to search ${region}`} />
      <Section title="Your scouts">
        {s.scouts.map((sc) => {
          const a = s.assignments.find((x) => x.scoutId === sc.id);
          const err = assignmentError(s, sc.id, null, region);
          return (
            <div key={sc.id} className="row static">
              <span className="who"><b>{sc.name}</b><small>Judgment {Math.round(sc.judgment * 100)} · {a ? `${a.personId ? `watching ${s.people[a.personId].last}` : `touring ${a.region}`} until ${dateLabel(a.due)} (${a.due - s.day} days)` : 'free'}</small></span>
              {!a && <button className="secondary" disabled={!!err} title={err ?? undefined} onClick={() => act({ type: 'scout', scoutId: sc.id, personId: null, region })}>Send · {gbp(MONEY.assignment)}</button>}
            </div>
          );
        })}
        <div className="controls"><label>Region to search<select value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></label></div>
      </Section>
      <Tabs value={view} onChange={setView} items={['Prospects', 'League', 'Shortlist']} />
      <div className="row head"><span className="who">Player</span><span className="col">Est.</span><span className="col wide-col">Pot.</span><span className="col">Seen</span></div>
      {known.map(({ d, p }) => {
        const a = ability(s, p);
        return <PlayerRow key={p.id} person={p} sub={`${playerAge(s, p)} · ${p.role} · ${p.clubId ? s.clubs[p.clubId].short : p.cost !== undefined ? `trial ${gbp(p.cost)}` : 'free'}`}
          cols={[a.currentLabel, <span className="range">{a.potentialLabel}</span>, `${Math.round(d.knowledge * 100)}%`]} />;
      })}
      {league.map((p) => <PlayerRow key={p.id} person={p} sub={`${playerAge(s, p)} · ${p.role} · ${s.clubs[p.clubId!].short}`} cols={['—', '—', 'none']} />)}
      {!known.length && !league.length && <p className="empty">{view === 'Shortlist' ? 'Shortlist a player from their report.' : 'Send a scout to a region to find prospects.'}</p>}
      <p className="meta pad">Estimates are opinions, not facts. "Seen" is how much has been observed. Academy places: {members(s, s.userClub, 'academy').length} of 12 used.</p>
    </>
  );
}
