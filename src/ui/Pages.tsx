import { coachingDelegated } from '../sim/coaching';
import { watching } from '../sim/scout';
import { planned } from '../sim/plans';
import { useState } from 'react';
import { VOTE_SHARES, type Electorate } from '../sim/rules';
import { parseSave, serialize } from '../sim/save';
import { veteranCareer } from '../sim/fixtures';
import type { Delegation } from '../sim/types';
import { DOMESTIC, leagueOf, marketOf } from '../sim/leagues';
import { Crest } from './art';
import { Header, PlayerRow, RowHead, Section, Stats, Tabs, TEST_WORLD, openRealCareer, openTestWorld, useGame } from './common';
import { TableRows } from './Home';
import { MatchStory } from './MatchReport';
import { count, dateLabel, seasonLabel } from './view';

export function TablePage() {
  const { s, go, tab } = useGame();
  const [shown, setShown] = tab('table', 'Your league');
  const league = s.leagues?.find((l) => l.name === shown);
  return (
    <>
      <Header title="League table" sub={s.leagues ? `${league?.name ?? 'Your league'} · ${seasonLabel(s.season)}` : undefined}>back</Header>
      <TableRows full league={league?.id} />
      {!league && <p className="meta pad">Tap a club for its results and squad.</p>}
      {!league && <button className="link pad" onClick={() => go({ name: 'world' })}>League history: honours, records and legends</button>}
      {s.leagues && <Tabs value={league?.name ?? 'Your league'} onChange={setShown} items={['Your league', ...s.leagues.map((l) => l.name)]} />}
      {league && (
        <>
          <p className="meta pad">Tap a club for its results and squad. Contracted seniors there can be bought.</p>
          {[...league.history].reverse().map((h) => (
            <Section key={h.season} title={seasonLabel(h.season)}>
              <p className="pad">Champions: {s.clubs[h.champion].name}</p>
              {h.topScorer && <PlayerRow person={s.people[h.topScorer.personId]} sub="Top scorer" cols={[h.topScorer.goals]} />}
              {s.awards.filter((a) => a.season === h.season && a.competition === league.id).map((a) => <button key={a.id} className="link pad" onClick={() => go({ name: 'award', id: a.id })}>{a.kind === 'youth' ? 'Young player' : 'Player'} award vote</button>)}
            </Section>
          ))}
          {!league.history.length && <p className="empty">Past champions appear after a full season.</p>}
        </>
      )}
    </>
  );
}

const MATCH = ['Min', 'G', 'A', 'Rating'];

export function Match({ id }: { id: string }) {
  const { s, go, back } = useGame();
  const f = s.fixtures.find((x) => x.id === id);
  if (!f?.result) return <><Header title="Match">back</Header><p className="empty">This match has not been played.</p></>;
  const r = f.result;
  const abroad = s.leagues?.find((l) => l.id === f.competition);
  // Between two rivals in your league only the score is given: player marks there, and the note naming the best, would be free scouting.
  const rivals = !abroad && f.home !== s.userClub && f.away !== s.userClub;
  const scorers = (club: string) => r.goals.filter((g) => g.clubId === club).map((g) => `${s.people[g.scorer].last} ${g.minute}'`).join(', ');
  const stories = s.stories.filter((x) => x.id.startsWith(`${f.id}:`));
  const firsts = s.milestones.filter((m) => m.day === f.day && (m.type === 'debut' || m.type === 'hattrick') && (m.clubId === f.home || m.clubId === f.away));
  return (
    <>
      <Header title="Full time" sub={`${abroad ? `${abroad.name} · ` : ''}Round ${f.round + 1} · ${dateLabel(f.day)}`}>back</Header>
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
      <MatchStory f={f} />
      {stories.length > 0 && <Section title="Reaction">{stories.map((x) => <p key={x.id} className="note"><b>{x.headline}</b><br />{x.body}</p>)}</Section>}
      {!rivals && r.notes.length > 0 && <ul className="notes">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {rivals ? <p className="meta pad">Player ratings are shown for your own matches.</p> : r.players.length ? [s.userClub === f.away ? f.away : f.home, s.userClub === f.away ? f.home : f.away].map((c) => (
        <Section key={c} title={`${s.clubs[c].short} ratings`}>
          <RowHead heads={MATCH} tight />
          {r.players.filter((m) => m.clubId === c).map((m) => <PlayerRow key={m.personId} person={s.people[m.personId]} sub={m.started ? m.role : `${m.role} sub`} cols={[m.minutes, m.goals, m.assists, m.rating.toFixed(1)]} heads={MATCH} tight />)}
        </Section>
      )) : <p className="meta pad">Player detail for past seasons is kept as season totals.</p>}
      <div className="sticky"><button className="primary" onClick={abroad ? back : () => go({ name: 'home' })}>{abroad ? 'Back' : 'Continue'}</button></div>
    </>
  );
}

export function Feed() {
  const { s } = useGame();
  // Abroad, only players with a scouting file make your feed.
  // A talk is between player and manager: it is not social media.
  const stories = s.stories.filter((x) => x.type !== 'talk' && (!s.leagues || (x.personId && s.dossiers[x.personId])
    || (x.clubId ? leagueOf(s, x.clubId) === DOMESTIC : !x.personId || marketOf(s.people[x.personId]) === DOMESTIC)));
  return (
    <>
      <Header title="Social feed" sub="Optional. Reading it changes nothing.">back</Header>
      {[...stories].reverse().slice(0, 40).map((x) => (
        <article key={x.id} className="note">
          <p className="meta">{dateLabel(x.day)} · {x.verified ? 'Verified' : 'Rumour'}</p>
          <p><b>{x.headline}</b></p><p>{x.body}</p>
          {x.reactions.map((r) => <p key={r} className="meta">Supporters' view: {r}</p>)}
          <p className="meta">Effects: {x.effects.join(' · ')}</p>
        </article>
      ))}
      {!stories.length && <p className="empty">Stories appear when something actually happens on the pitch.</p>}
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
      <Header title={a.kind === 'youth' ? 'Young player of the season' : 'Player of the season'} sub={`${s.leagues?.find((l) => l.id === a.competition)?.name ?? 'Domestic league'} · ${seasonLabel(a.season)}`}>back</Header>
      {a.note && <p className="meta pad">{a.note}</p>}
      {a.candidates.map((c, i) => (
        <article key={c.personId} className={a.winners.includes(c.personId) ? 'card honour' : 'card'}>
          <PlayerRow person={s.people[c.personId]} sub={`${s.clubs[c.clubId].short} · ${count(c.goals, 'goal')} · ${count(c.assists, 'assist')} · ${c.minutes} mins`} cols={[c.total.toFixed(2)]} />
          <Stats items={groups.map((g) => [c.shares[g].toFixed(1), `${GROUP_NAMES[g]} ${VOTE_SHARES[g] * 100}%`])} />
          <p className="meta">Merit {c.merit.toFixed(1)}{i > 0 ? ` · ${(a.candidates[0].total - c.total).toFixed(2)} behind first` : ''}</p>
        </article>
      ))}
      <p className="meta pad">Only players with merit of 55 or more and 504 minutes can be voted for. Results are frozen on publication.</p>
    </>
  );
}

/** What happens while each box is ticked. */
const WHAT: Record<keyof Delegation, string> = {
  lineup: 'Staff pick the side for every match.', interviews: 'Staff answer the press and your players. No promises are made.',
  contracts: 'Staff decide at season end who is renewed or promoted. Off, contracts you do not renew run out, and academy players you do not promote leave at 19.',
  training: 'Reviewed at the first training. Plans you set yourself are left alone.', squad: 'Between seasons, staff promote or sign players to fill gaps in the squad.',
  offers: 'Offers no longer pause play. Any you leave unanswered lapse.', coaching: 'Staff name the academy players who get extra coaching.',
  scouting: 'Scouts watch your shortlist and young prospects in doubt, then search. Trips cost as usual; nothing is signed or passed.',
};

export function Settings() {
  const { s, act, newCareer, loadState } = useGame();
  const [error, setError] = useState('');
  const labels: Record<keyof Delegation, string> = { lineup: 'Team selection', interviews: 'Interviews and player talks', contracts: 'Renewals and graduates', training: 'Development plans each season', squad: 'Emergency squad cover', offers: 'Decline offers for my players', coaching: 'Individual coaching places', scouting: 'Scouting trips' };
  const download = () => {
    const url = URL.createObjectURL(new Blob([serialize(s)], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `${TEST_WORLD ? 'two-league-test' : 'career'}-season-${s.season + 1}.json` });
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <Header title="Settings">back</Header>
      {TEST_WORLD && (
        <Section title="Test world">
          <div className="actions">
            <p className="meta">A two-league test fixture, saved apart from your career. Your career is not opened or changed here.</p>
            <button className="secondary" onClick={openRealCareer}>Return to my career</button>
          </div>
        </Section>
      )}
      <Section title="Delegate to staff">
        {(Object.keys(labels) as (keyof Delegation)[]).filter((k) => (k !== 'training' || planned(s)) && (k !== 'coaching' || s.rules >= 3) && (k !== 'scouting' || watching(s))).map((k) => (
          <label key={k} className="check"><input type="checkbox" checked={k === 'coaching' ? coachingDelegated(s) : !!s.delegation[k]} onChange={(e) => act({ type: 'delegate', key: k, value: e.target.checked })} /><span>{labels[k]}<small className="under">{WHAT[k]}</small></span></label>
        ))}
      </Section>
      <Section title="Save">
        <div className="actions">
          <p className="meta">Saved on this device after every action, keeping the previous save as a backup.</p>
          <button className="secondary" onClick={download}>{TEST_WORLD ? 'Export test world' : 'Export career'}</button>
          <label className="field">{TEST_WORLD ? 'Import test world' : 'Import career'}<input type="file" accept="application/json,.json" onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              const next = parseSave(await file.text());
              if ((next.fixtureMode === 'two-league') !== TEST_WORLD) {
                setError(TEST_WORLD ? 'That file is not a two-league test world. Your test world is unchanged.'
                  : 'That file is a two-league test world, which opens only inside the test world. Your current career is unchanged.');
                return;
              }
              if (window.confirm(TEST_WORLD ? 'Replace the test world with this file?' : 'Replace the current career with this file?')) loadState(next);
              setError('');
            } catch (err) { setError(`${(err as Error).message}. Your current ${TEST_WORLD ? 'test world' : 'career'} is unchanged.`); }
          }} /></label>
          {error && <p className="warn" role="alert">{error}</p>}
          <button className="secondary" onClick={() => {
            if (!window.confirm(TEST_WORLD ? 'Start a new test world? Export first if you want to keep this one.' : 'Start a new career? Export first if you want to keep this one.')) return;
            newCareer();
          }}>{TEST_WORLD ? 'New test world' : 'New career'}</button>
        </div>
      </Section>
      {!TEST_WORLD && (
        <Section title="Review tools">
          <div className="actions">
            <p className="meta">Opens a labelled test career with a veteran about to retire. It is not saved; reload to return to your career.</p>
            <button className="secondary" onClick={() => loadState(veteranCareer())}>Preview test fixture</button>
            <p className="meta">A test world with a second league, saved apart from your career.</p>
            <button className="secondary" onClick={openTestWorld}>Open two-league test world</button>
          </div>
        </Section>
      )}
    </>
  );
}
