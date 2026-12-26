import { coachingDelegated } from '../sim/coaching';
import { useState } from 'react';
import { VOTE_SHARES, type Electorate } from '../sim/rules';
import { parseSave, serialize } from '../sim/save';
import { veteranCareer } from '../sim/fixtures';
import type { Delegation } from '../sim/types';
import { Crest } from './art';
import { Header, PlayerRow, Section, Stats, useGame } from './common';
import { TableRows } from './Home';
import { dateLabel, seasonLabel } from './view';

export const TablePage = () => (<><Header title="League table">back</Header><TableRows full /></>);

export function Match({ id }: { id: string }) {
  const { s, go } = useGame();
  const f = s.fixtures.find((x) => x.id === id);
  if (!f?.result) return <><Header title="Match">back</Header><p className="empty">This match has not been played.</p></>;
  const r = f.result;
  const scorers = (club: string) => r.goals.filter((g) => g.clubId === club).map((g) => `${s.people[g.scorer].last} ${g.minute}'`).join(', ');
  const stories = s.stories.filter((x) => x.id.startsWith(`${f.id}:`));
  const firsts = s.milestones.filter((m) => m.day === f.day && (m.type === 'debut' || m.type === 'hattrick') && (m.clubId === f.home || m.clubId === f.away));
  return (
    <>
      <Header title="Full time" sub={`Round ${f.round + 1} · ${dateLabel(f.day)}`}>back</Header>
      <div className="score">
        <div><Crest club={s.clubs[f.home]} size={48} /><b>{s.clubs[f.home].short}</b><small>{scorers(f.home)}</small></div>
        <strong>{r.home.goals}–{r.away.goals}</strong>
        <div><Crest club={s.clubs[f.away]} size={48} /><b>{s.clubs[f.away].short}</b><small>{scorers(f.away)}</small></div>
      </div>
      {firsts.map((m) => <div key={m.id} className="card honour"><p><b>{s.people[m.personId].first} {s.people[m.personId].last}</b>: {m.text}</p></div>)}
      <table className="data">
        <tbody>
          {([['Shots', 'shots'], ['On target', 'onTarget'], ['Expected goals', 'xg'], ['Possession %', 'possession']] as const).map(([l, k]) => <tr key={k}><td>{r.home[k]}</td><td className="center">{l}</td><td>{r.away[k]}</td></tr>)}
        </tbody>
      </table>
      {stories.length > 0 && <Section title="Reaction">{stories.map((x) => <p key={x.id} className="note"><b>{x.headline}</b><br />{x.body}</p>)}</Section>}
      {r.notes.length > 0 && <ul className="notes">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {r.players.length ? [s.userClub === f.away ? f.away : f.home, s.userClub === f.away ? f.home : f.away].map((c) => (
        <Section key={c} title={`${s.clubs[c].short} ratings`}>
          <div className="row head"><span className="who">Player</span><span className="col">Min</span><span className="col">G</span><span className="col">A</span><span className="col">Rating</span></div>
          {r.players.filter((m) => m.clubId === c).map((m) => <PlayerRow key={m.personId} person={s.people[m.personId]} sub={m.started ? m.role : `${m.role} sub`} cols={[m.minutes, m.goals, m.assists, m.rating.toFixed(1)]} />)}
        </Section>
      )) : <p className="meta pad">Player detail for past seasons is kept as season totals.</p>}
      <div className="sticky"><button className="primary" onClick={() => go({ name: 'home' })}>Continue</button></div>
    </>
  );
}

export function Feed() {
  const { s } = useGame();
  return (
    <>
      <Header title="Social feed" sub="Optional. Reading it changes nothing.">back</Header>
      {[...s.stories].reverse().slice(0, 40).map((x) => (
        <article key={x.id} className="note">
          <p className="meta">{dateLabel(x.day)} · {x.verified ? 'Verified' : 'Rumour'}</p>
          <p><b>{x.headline}</b></p><p>{x.body}</p>
          {x.reactions.map((r) => <p key={r} className="meta">Supporters' view: {r}</p>)}
          <p className="meta">Effects: {x.effects.join(' · ')}</p>
        </article>
      ))}
      {!s.stories.length && <p className="empty">Stories appear when something actually happens on the pitch.</p>}
    </>
  );
}

const GROUP_NAMES: Record<Electorate, string> = { fans: 'Fans', press: 'Press', captains: 'Captains', coaches: 'Coaches', players: 'Players' };

export function AwardPage({ id }: { id: string }) {
  const { s } = useGame();
  const a = s.awards.find((x) => x.id === id)!;
  const groups = Object.keys(VOTE_SHARES) as Electorate[];
  return (
    <>
      <Header title={a.kind === 'youth' ? 'Young player of the season' : 'Player of the season'} sub={`Domestic league · ${seasonLabel(a.season)}`}>back</Header>
      {a.note && <p className="meta pad">{a.note}</p>}
      {a.candidates.map((c, i) => (
        <article key={c.personId} className={a.winners.includes(c.personId) ? 'card honour' : 'card'}>
          <PlayerRow person={s.people[c.personId]} sub={`${s.clubs[c.clubId].short} · ${c.goals} goals · ${c.assists} assists · ${c.minutes} mins`} cols={[c.total.toFixed(2)]} />
          <Stats items={groups.map((g) => [c.shares[g].toFixed(1), `${GROUP_NAMES[g]} ${VOTE_SHARES[g] * 100}%`])} />
          <p className="meta">Merit {c.merit.toFixed(1)}{i > 0 ? ` · ${(a.candidates[0].total - c.total).toFixed(2)} behind first` : ''}</p>
        </article>
      ))}
      <p className="meta pad">Only players with merit of 55 or more and 504 minutes can be voted for. Results are frozen on publication.</p>
    </>
  );
}

export function Settings() {
  const { s, act, newCareer, loadState, go } = useGame();
  const [error, setError] = useState('');
  const labels: Record<keyof Delegation, string> = { lineup: 'Team selection', interviews: 'Interviews', contracts: 'Renewals and graduates', training: 'Routine training', squad: 'Emergency squad cover', offers: 'Decline offers for my players', coaching: 'Individual coaching places' };
  const download = () => {
    const url = URL.createObjectURL(new Blob([serialize(s)], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `career-season-${s.season + 1}.json` });
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <Header title="Settings">back</Header>
      <Section title="Delegate to staff">
        {(Object.keys(labels) as (keyof Delegation)[]).filter((k) => k !== 'training' && (k !== 'coaching' || s.rules >= 3)).map((k) => (
          <label key={k} className="check"><input type="checkbox" checked={k === 'coaching' ? coachingDelegated(s) : !!s.delegation[k]} onChange={(e) => act({ type: 'delegate', key: k, value: e.target.checked })} />{labels[k]}</label>
        ))}
      </Section>
      <Section title="Save">
        <div className="actions">
          <p className="meta">Saved on this device after every action, keeping the previous save as a backup.</p>
          <button className="secondary" onClick={download}>Export career</button>
          <label className="field">Import career<input type="file" accept="application/json,.json" onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try { const next = parseSave(await file.text()); if (window.confirm('Replace the current career with this file?')) { loadState(next); go({ name: 'home' }); } setError(''); }
            catch (err) { setError(`${(err as Error).message}. Your current career is unchanged.`); }
          }} /></label>
          {error && <p className="warn" role="alert">{error}</p>}
          <button className="secondary" onClick={() => { if (window.confirm('Start a new career? Export first if you want to keep this one.')) newCareer(); }}>New career</button>
        </div>
      </Section>
      <Section title="Review tools">
        <div className="actions">
          <p className="meta">Opens a labelled test career with a veteran about to retire. It is not saved; reload to return to your career.</p>
          <button className="secondary" onClick={() => { loadState(veteranCareer()); go({ name: 'home' }); }}>Preview test fixture</button>
        </div>
      </Section>
    </>
  );
}
