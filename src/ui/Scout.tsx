import { useState } from 'react';
import { NAMES, REGIONS } from '../sim/data';
import { assignmentError, followUpError, LOCAL_CONTACT, scoutFee, watching } from '../sim/scout';
import { gbp } from '../sim/money';
import { sameMarket } from '../sim/leagues';
import { MONEY, SCOUT_EYE, WATCH } from '../sim/rules';
import { deskCovers, tripDays } from '../sim/projects';
import { members } from '../sim/squad';
import { Header, PlayerRow, Section, Tabs, useGame } from './common';
import { TrackRecord } from './Watch';
import { ability, dateLabel, marketView, playerAge } from './view';
import { ScoutInterest } from './Interest';
import { ReleasedList } from './Released';

export function Scout() {
  const { s, act, tab } = useGame();
  const [view, setView] = tab('scout', 'Prospects');
  const [region, setRegion] = useState<string>(REGIONS[0]);
  const days = tripDays(s, s.userClub, region);
  const finds = (s.finds ?? []).filter((f) => deskCovers(s, s.userClub, f.region, f.day));
  const known = view === 'Released' ? [] : Object.values(s.dossiers).map((d) => ({ d, p: s.people[d.personId] }))
    .filter(({ p }) => p.clubId !== s.userClub && p.squad !== 'retired' && p.squad !== 'departed')
    .filter(({ d }) => !watching(s) || (view === 'Passed') === (d.passed !== undefined))
    .filter(({ d, p }) => (view === 'Passed' && watching(s) ? true : view === 'Shortlist' ? d.shortlisted : view === 'League' ? p.squad === 'senior' : p.squad !== 'senior'))
    .sort((a, b) => (b.d.estimate?.current ?? -1) - (a.d.estimate?.current ?? -1) || a.p.id.localeCompare(b.p.id));
  // Players abroad appear here only once there is a file on them.
  const league = view === 'League' ? Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== s.userClub && !s.dossiers[p.id] && sameMarket(s, s.userClub, p))
    .sort((a, b) => a.clubId!.localeCompare(b.clubId!) || a.last.localeCompare(b.last)) : [];

  return (
    <>
      <Header title="Scout" sub={`${gbp(MONEY.assignment)} per assignment · ${days} days to search ${region}`} />
      {finds.length > 0 && (
        <Section title="Search results">
          {finds.map((f) => {
            const scout = s.scouts.find((x) => x.id === f.scoutId)!;
            return (
              <div key={f.id}>
                <p className="meta pad">{f.region} · {scout.name} · back {dateLabel(f.day)}. Sending {scout.name} out again, here or elsewhere, closes these follow-ups.</p>
                <div className="row head"><span className="who">Player</span><span className="col">Est.</span><span className="col wide-col">Pot.</span><span className="col">Seen</span></div>
                {f.personIds.map((id) => {
                  const p = s.people[id];
                  const a = ability(s, p);
                  const why = followUpError(s, f.id, id);
                  const due = s.day + tripDays(s, s.userClub, NAMES[p.nat].region);
                  const whyId = `why-${f.id}-${id}`;
                  return (
                    <div key={id} className="found">
                      <PlayerRow person={p} sub={`${playerAge(s, p)} · ${p.role} · ${p.clubId ? s.clubs[p.clubId].short : p.squad === 'pool' && p.cost !== undefined ? `trial ${gbp(p.cost)}` : 'unattached'}`}
                        cols={[a.currentLabel, <span className="range">{a.potentialLabel}</span>, a.knowledge === null ? '—' : `${Math.round(a.knowledge * 100)}%`]} />
                      <div className="follow">
                        <button className="secondary wide" disabled={!!why} aria-describedby={why ? whyId : undefined} onClick={() => act({ type: 'followUp', findId: f.id, personId: id })}>Follow up {p.last} · {scoutFee(s, id) ? gbp(scoutFee(s, id)) : 'no fee'} · report due {dateLabel(due)}</button>
                        {why && <p id={whyId} className="warn">{why}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </Section>
      )}
      <Section title="Your scouts">
        {s.scouts.map((sc) => {
          const a = s.assignments.find((x) => x.scoutId === sc.id);
          const err = assignmentError(s, sc.id, null, region);
          return (
            <div key={sc.id} className="row static">
              <span className="who"><b>{sc.name}</b><small>Judgment {Math.round(sc.judgment * 100)} · {a ? `${a.personId ? `watching ${s.people[a.personId].last}${a.visit ? `, visit ${a.visit} of ${WATCH.visits}` : ''}` : `touring ${a.region}`} until ${dateLabel(a.due)} (${a.due - s.day} days)` : 'free'}</small>{watching(s) && SCOUT_EYE[sc.id] && <small>Best on: {SCOUT_EYE[sc.id].about.toLowerCase()}</small>}</span>
              {!a && (
                <span className="send">
                  <button className="secondary" disabled={!!err} title={err ?? undefined} onClick={() => act({ type: 'scout', scoutId: sc.id, personId: null, region })}>Send · {gbp(MONEY.assignment)}</button>
                  <small>{err ?? `Report due ${dateLabel(s.day + days)} · ${days} days`}</small>
                </span>
              )}
            </div>
          );
        })}
        {watching(s) && <TrackRecord />}
        <div className="controls"><label>Region to search<select value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></label></div>
        <label className="check"><input type="checkbox" checked={!!s.pauseReports} onChange={(e) => act({ type: 'pauseReports', value: e.target.checked })} />Pause Play when a search returns names</label>
      </Section>
      <ScoutInterest />
      <Tabs value={view} onChange={setView} items={watching(s) ? ['Prospects', 'League', 'Released', 'Shortlist', 'Passed'] : ['Prospects', 'League', 'Released', 'Shortlist']} />
      {view !== 'Released' && <div className="row head"><span className="who">Player</span><span className="col">Est.</span><span className="col wide-col">Pot.</span><span className="col">Seen</span></div>}
      {known.map(({ d, p }) => {
        const a = ability(s, p);
        const tipped = p.squad === 'pool' && d.observations.length === 1 && d.observations[0].scout === LOCAL_CONTACT;
        return <PlayerRow key={p.id} person={p} sub={`${d.passed !== undefined ? `Passed ${dateLabel(d.passed)} · ` : ''}${tipped ? 'Local tip · ' : ''}${playerAge(s, p)} · ${p.role} · ${p.clubId ? s.clubs[p.clubId].short : p.cost !== undefined && sameMarket(s, s.userClub, p) ? `trial ${gbp(p.cost)}` : 'free'}${sameMarket(s, s.userClub, p) ? '' : ' · abroad'}${watching(s) && marketView(s, p)?.edge === 1 ? ' · better than their record' : ''}`}
          cols={[a.currentLabel, <span className="range">{a.potentialLabel}</span>, `${Math.round(d.knowledge * 100)}%`]} />;
      })}
      {league.map((p) => <PlayerRow key={p.id} person={p} sub={`${playerAge(s, p)} · ${p.role} · ${s.clubs[p.clubId!].short}`} cols={['—', '—', 'none']} />)}
      {view === 'Released' && <ReleasedList />}
      {view !== 'Released' && !known.length && !league.length && <p className="empty">{view === 'Passed' && watching(s) ? 'Players you pass on are kept here.' : view === 'Shortlist' ? 'Shortlist a player from their report.' : 'Send a scout to a region to find prospects.'}</p>}
      <p className="meta pad">Estimates are opinions, not facts. "Seen" is how much has been observed. Academy places: {members(s, s.userClub, 'academy').length} of 12 used.</p>
    </>
  );
}
