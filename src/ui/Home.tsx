import { useState } from 'react';
import { ASK, FORMATIONS, LAST_DAY, TALK, YEAR } from '../sim/rules';
import { fairTalks } from '../sim/personality';
import { blocking, expiringContracts } from '../sim/decisions';
import { table } from '../sim/table';
import { DOMESTIC, leagueOf } from '../sim/leagues';
import { nextFixture } from '../sim/season';
import { feeRules, windowOpen } from '../sim/market';
import { lineupProblems } from '../sim/squad';
import { gbp, spendable } from '../sim/money';
import { Crest, Stadium } from './art';
import { PlayerRow, Section, Stats, useGame } from './common';
import { count, dateLabel, daysLeft, ordinal, playerAge, weekLabel } from './view';

export function TableRows({ full, league }: { full?: boolean; league?: string }) {
  const { s, go } = useGame();
  const rows = table(s, undefined, league);
  const me = rows.findIndex((r) => r.clubId === s.userClub);
  const from = Math.max(0, Math.min(me - 1, rows.length - 3));
  return (
    <table className="data">
      <thead><tr><th>Pos</th><th className="left">Club</th><th>P</th>{full && <><th>W</th><th>D</th><th>L</th></>}<th>GD</th><th>Pts</th></tr></thead>
      <tbody>
        {(full ? rows : rows.slice(from, from + 3)).map((r) => (
          <tr key={r.clubId} className={r.clubId === s.userClub ? 'active' : ''}>
            <td>{rows.indexOf(r) + 1}</td>
            <td className="left">{full
              ? <button className="club-cell club-link" aria-label={`${s.clubs[r.clubId].name}: ${r.clubId === s.userClub ? 'results and fixtures' : 'results and squad'}`} onClick={() => go({ name: 'club-view', id: r.clubId })}><Crest club={s.clubs[r.clubId]} size={20} /><span>{s.clubs[r.clubId].short}</span></button>
              : <span className="club-cell"><Crest club={s.clubs[r.clubId]} size={20} />{s.clubs[r.clubId].short}</span>}</td>
            <td>{r.played}</td>{full && <><td>{r.won}</td><td>{r.drawn}</td><td>{r.lost}</td></>}
            <td>{r.gd > 0 ? `+${r.gd}` : r.gd}</td><td><b>{r.points}</b></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What each answer to a player leads to, in words. The sizes of the effects are not the manager's to see. */
function consequence(choice: string, staffPick: boolean, weighed: boolean) {
  if (choice === 'pledge-minutes') return `Trust rises now, and falls sharply if broken. Matches missed injured do not count.${staffPick ? ' Your staff will pick them until it is met.' : ''}`;
  if (choice === 'pledge-promotion') return weighed ? 'Trust rises a little now, and more when you do it. Miss it and it falls sharply.' : 'Trust rises now. Promote them in time, or it falls sharply.';
  if (choice === 'honest') return 'No promise. They may respect it or take it badly.';
  return 'No promise, and nothing changes.';
}

export function Home() {
  const { s, act, go, tab } = useGame();
  const [, setSquadView] = tab('squad', 'Lineup');
  const [inboxShown, setInboxShown] = tab('inbox', 'few');
  const club = s.clubs[s.userClub];
  const rows = table(s);
  const rank = rows.findIndex((r) => r.clubId === s.userClub);
  const next = nextFixture(s);
  const problems = s.delegation.lineup ? [] : lineupProblems(s, s.userClub, s.lineup);
  const offers = s.bids.filter((b) => b.status === 'open' && b.seller === s.userClub);
  const decisions = s.stories.filter((x) => x.decision && !x.decision.chosen);
  // What came of a talk answered today, so the card does not just vanish.
  const talked = s.stories.filter((x) => x.type === 'talk' && x.day === s.day && x.decision?.chosen);
  const pausing = nextFixture(s) ? blocking(s, nextFixture(s)!.day) : blocking(s, s.season * YEAR + LAST_DAY);
  const expiring = expiringContracts(s);
  const queued = [
    ...s.bids.filter((b) => b.status === 'agreed' && b.buyer === s.userClub),
    ...(s.signings ?? []).filter((x) => x.status === 'queued' && x.clubId === s.userClub),
  ];
  // The inbox shows three items, so a recent arrival from abroad is named here until their debut.
  const arrivals = s.leagues ? s.transfers.filter((t) => t.to === s.userClub && t.from && leagueOf(s, t.from) !== DOMESTIC && s.day - t.day <= 28
    && s.people[t.personId].clubId === s.userClub && s.people[t.personId].debut[s.userClub] === undefined) : [];
  const messages = [...s.inbox].sort((a, b) => a.rank - b.rank || b.day - a.day);
  const inbox = inboxShown === 'all' ? messages : messages.slice(0, 3);
  const last = [...s.fixtures].reverse().find((f) => f.result && (f.home === s.userClub || f.away === s.userClub) && f.season === s.season);
  const summary = s.history.at(-1);
  const home = next?.home === s.userClub;
  const opponent = next ? s.clubs[home ? next.away : next.home] : null;
  const pending = s.assignments.filter((a) => next && a.due <= next.day);
  const playedToday = s.fixtures.some((f) => f.day === s.day && f.result && (f.home === s.userClub || f.away === s.userClub));
  const arrived = s.pauseReports && !playedToday ? (s.finds ?? []).filter((f) => f.day === s.day) : [];

  const openLink = (link?: string) => {
    if (!link) return;
    const [kind, id] = link.split(':');
    if (kind === 'player' || (kind === 'scout' && id)) go({ name: 'player', id });
    else {
      // The only message about the squad is the one on contracts running out.
      if (kind === 'squad') setSquadView('Contracts');
      go({ name: kind as 'squad' | 'scout' | 'academy' });
    }
  };

  const leaves = windowOpen(s) ? 'now' : 'when the window opens, if the deal still stands then';
  /** What came of asking for more, so the card does not just vanish. */
  const [answered, setAnswered] = useState('');
  const sales = s.bids.filter((b) => b.status === 'agreed' && b.seller === s.userClub);
  /** A sale cannot be taken back, so one stray tap must not make it. */
  const sell = (b: (typeof offers)[number]) => {
    const p = s.people[b.personId];
    if (!window.confirm(`Sell ${p.first} ${p.last} to ${s.clubs[b.buyer].short} for ${gbp(b.fee)}?\n\nThey leave ${leaves}. This cannot be undone.`)) return;
    const now = act({ type: 'answerBid', bidId: b.id, answer: 'accept' })?.bids.find((x) => x.id === b.id);
    // The buyer can no longer pay: say so, or the card would just vanish.
    if (now?.status === 'withdrawn') setAnswered(`${p.first} ${p.last} stays. ${now.reason}.`);
  };
  const higher = (b: (typeof offers)[number]) => (feeRules(s) ? Math.ceil((b.fee * ASK) / 10_000) * 10_000 : Math.round((b.fee * 1.15) / 100_000) * 100_000);
  const ask = (b: (typeof offers)[number]) => {
    const p = s.people[b.personId], club = s.clubs[b.buyer].short;
    if (window.confirm(`Ask ${club} for ${gbp(higher(b))} for ${p.first} ${p.last}?\n\nIf they agree, the sale is made and ${p.last} leaves ${leaves}. If not, the offer is gone.`)) {
      const next = act({ type: 'answerBid', bidId: b.id, answer: 'counter', counter: higher(b) });
      const now = next?.bids.find((x) => x.id === b.id);
      if (now) setAnswered(now.status === 'withdrawn' ? `${p.first} ${p.last} stays. ${now.reason}.` : `${club} agreed to pay ${gbp(now.fee)} for ${p.first} ${p.last}.`);
    }
  };

  return (
    <>
      <div className="clubbar">
        <Crest club={club} size={52} />
        <div><h1>{club.name}</h1><p className="meta">{weekLabel(s)}{s.fixtureMode && ' · TEST FIXTURE'}</p></div>
      </div>
      <Stats items={[[rows[rank].played ? ordinal(rank + 1) : '—', 'Position'], [rows[rank].points, 'Points'], [gbp(spendable(s, s.userClub).fee), 'Transfer money']]} />
      <Stadium club={next && !home ? opponent! : club} />

      {offers.map((b) => (
        <div key={b.id} className="card urgent">
          <p><b>{s.clubs[b.buyer].short} offer {gbp(b.fee)}</b> for {s.people[b.personId].first} {s.people[b.personId].last}. Answer by {dateLabel(b.deadline)}: {daysLeft(s, b.deadline)}, then it lapses.</p>
          <p className="meta">{b.reason}{b.firm && '. A firm offer: they will not pay more'}</p>
          <PlayerRow person={s.people[b.personId]} sub={`${s.people[b.personId].role} · age ${playerAge(s, s.people[b.personId])} · open player`} cols={[<span aria-hidden="true">›</span>]} />
          <div className="btn-row">
            <button className="secondary" onClick={() => sell(b)}>Accept</button>
            {!b.countered && <button className="secondary" disabled={b.firm} onClick={() => ask(b)}>Ask {gbp(higher(b))}</button>}
            <button className="secondary" onClick={() => act({ type: 'answerBid', bidId: b.id, answer: 'decline' })}>Decline</button>
          </div>
          {!b.countered && !b.firm && <p className="meta">Asking for more settles it: they pay and sign the player, or walk away.</p>}
        </div>
      ))}
      {decisions.map((d) => {
        const due = <p className="meta">Answer by {dateLabel(d.decision!.deadline)}: {daysLeft(s, d.decision!.deadline)}, then staff handle it.</p>;
        const answer = (choice: string) => act({ type: 'decide', storyId: d.id, choice });
        if (d.type !== 'talk') return (
          <div key={d.id} className="card urgent">
            <p><b>{d.headline}</b></p>
            {due}
            <div className="btn-row options">{d.decision!.options.map((o) => <button key={o.id} className="secondary" onClick={() => answer(o.id)}>{o.label}</button>)}</div>
          </div>
        );
        const who = s.people[d.personId!];
        return (
          <div key={d.id} className="card urgent talk" role="group" aria-label={d.headline}>
            <p><b>{d.headline}</b></p>
            <PlayerRow person={who} sub={`${who.squad === 'academy' ? 'Academy' : 'Senior'} ${who.role} · open player`} cols={[<span aria-hidden="true">›</span>]} />
            <p>{d.body}</p>
            {due}
            <div className="options">{d.decision!.options.map((o) => (
              <button key={o.id} className="secondary option" onClick={() => answer(o.id)}>
                <b>{o.id === 'pledge-minutes' ? `Promise ${TALK.minutes} minutes in ${TALK.rounds} matches` : o.label}</b>
                <small>{consequence(o.id, s.delegation.lineup, fairTalks(s))}</small>
              </button>
            ))}</div>
          </div>
        );
      })}
      {talked.map((d) => (
        <button key={d.id} className="row" role="status" onClick={() => go({ name: 'player', id: d.personId! })}>
          <span className="who"><b>Talk with {s.people[d.personId!].first} {s.people[d.personId!].last}</b><small>{d.effects.join(' · ')}</small></span><span aria-hidden="true">›</span>
        </button>
      ))}

      {answered && <p className="note" role="status">{answered}</p>}
      {sales.length > 0 && <p className="meta pad">Agreed sales, to complete when the window opens: {sales.map((b) => `${s.people[b.personId].last} to ${s.clubs[b.buyer].short} (${gbp(b.fee)})`).join(', ')}.</p>}
      {queued.length > 0 && <p className="meta pad">Agreed, joining when the window opens: {queued.map((x) => `${s.people[x.personId].last} (${gbp(x.fee)})`).join(', ')}. Their fees and wages are set aside.</p>}

      {arrivals.map((t) => (
        <button key={t.personId} className="row" onClick={() => go({ name: 'player', id: t.personId })}>
          <span className="who"><b>Signed: {s.people[t.personId].first} {s.people[t.personId].last}</b><small>Joined from {s.clubs[t.from!].name} · {dateLabel(t.day)}</small></span><span aria-hidden="true">›</span>
        </button>
      ))}

      {pausing.length > 0 && (
        <div className="card urgent" role="status">
          <p><b>Paused: {pausing.length === 1 ? 'a decision' : `${pausing.length} decisions`} would lapse before {next ? 'the next match' : 'the season ends'}.</b> Answer above{pausing.some((d) => d.kind === 'offer') ? ', or turn the offers down' : ''}.</p>
          {pausing.some((d) => d.kind === 'offer') && <button className="secondary wide" onClick={() => act({ type: 'declineOffers' })}>Decline all offers</button>}
        </div>
      )}

      {arrived.length > 0 && (
        <div className="card search-back" role="status">
          <p><b>Search back: {[...new Set(arrived.map((f) => f.region))].join(', ')}.</b> Found {arrived.flatMap((f) => f.personIds).map((id) => `${s.people[id].first} ${s.people[id].last}`).join(', ')}.</p>
          <button className="secondary wide" onClick={() => go({ name: 'scout' })}>Open Scout</button>
        </div>
      )}

      {next && opponent ? (
        <div className="fixture">
          <div className="versus"><Crest club={club} size={44} /><div><h2>{club.short} v {opponent.short}</h2><p className="meta">Round {next.round + 1} of 14 · {home ? 'Home' : 'Away'} · {dateLabel(next.day)}</p></div><Crest club={opponent} size={44} /></div>
          {problems.length
            ? <><p className="warn" role="alert">{problems[0]}</p><button className="primary" onClick={() => go({ name: 'squad' })}>Fix lineup</button></>
            : <button className="primary" disabled={pausing.length > 0} onClick={() => {
              // A new offer on the way leaves the match unplayed: stay here and show it.
              if (act({ type: 'play' })?.fixtures.find((f) => f.id === next.id)?.result) go({ name: 'match', id: next.id });
              else document.querySelector('.screen')?.scrollTo({ top: 0 });
            }}>Play match</button>}
          <button className="secondary wide" onClick={() => go({ name: 'preview' })}>Match preview: {opponent.short}</button>
          {pending.length > 0 && <button className="secondary wide" disabled={pausing.length > 0} onClick={() => act({ type: 'advance' })}>Wait for scout report first</button>}
          <p className="meta center">{s.clubs[s.userClub].formation} ({FORMATIONS[club.formation].length} selected) · {club.approach} · {opponent.short} form {rows.find((r) => r.clubId === opponent.id)!.form.slice(-5).join(' ') || 'none yet'}</p>
        </div>
      ) : (
        <div className="fixture">
          <h2 className="center">Season {s.season + 1} is complete</h2>
          {expiring.length > 0 && <>
            <p className="warn">{count(expiring.length, 'contract')} ending. Open a player to renew, or let them leave.</p>
            {expiring.map((p) => <PlayerRow key={p.id} person={p} sub={`${p.role} · age ${playerAge(s, p)}`} cols={[<span aria-hidden="true">›</span>]} />)}
          </>}
          <button className="primary" disabled={pausing.length > 0} onClick={() => {
            act({ type: 'endSeason', letContractsLapse: expiring.length > 0 });
            document.querySelector('.screen')?.scrollTo({ top: 0 });
          }}>
            {expiring.length ? `Let ${expiring.length} leave and finish season` : 'Finish season'}
          </button>
        </div>
      )}

      {summary && s.fixtures.every((f) => f.season !== s.season || !f.result) && (
        <Section title={`Last season`}>
          <ul className="notes">
            <li>{s.clubs[summary.champion].short} won the league. You finished {ordinal(summary.userRank)}.</li>
            <li>{summary.surprise}</li><li>{summary.decision}</li><li>{summary.next}</li>
          </ul>
          {s.awards.filter((a) => a.season === summary.season && a.winners.length && !a.competition).map((a) => (
            <button key={a.id} className="row" onClick={() => go({ name: 'award', id: a.id })}>
              <span className="who"><b>{a.kind === 'youth' ? 'Young player' : 'Player'} of the season</b><small>{a.winners.map((w) => s.people[w].last).join(', ')} · see the vote</small></span>
            </button>
          ))}
        </Section>
      )}

      {last && <button className="row" onClick={() => go({ name: 'match', id: last.id })}><span className="who"><b>Last match: {s.clubs[last.home].short} {last.result!.home.goals}–{last.result!.away.goals} {s.clubs[last.away].short}</b><small>Report and player ratings</small></span><span aria-hidden="true">›</span></button>}
      <button className="row" onClick={() => go({ name: 'club-view', id: s.userClub })}><span className="who"><b>Results and fixtures</b><small>Your season, match by match</small></span><span aria-hidden="true">›</span></button>

      <Section title="League table" action={<button className="link" onClick={() => go({ name: 'table' })}>Full table</button>}><TableRows /></Section>
      <Section title={`Inbox (${s.inbox.length})`} action={<button className="link" onClick={() => go({ name: 'feed' })}>Social feed</button>}>
        {inbox.map((m) => {
          const text = <span className="who"><b>{m.title}</b><small>{m.body}</small></span>;
          return m.link ? <button key={m.id} className="row" onClick={() => openLink(m.link)}>{text}<span aria-hidden="true">›</span></button> : <div key={m.id} className="row">{text}</div>;
        })}
        {messages.length > 3 && <button className="link pad" aria-expanded={inboxShown === 'all'} onClick={() => setInboxShown(inboxShown === 'all' ? 'few' : 'all')}>{inboxShown === 'all' ? 'Show fewer messages' : `Show all ${messages.length} messages`}</button>}
        {!inbox.length && <p className="empty">Nothing needs you.</p>}
      </Section>
    </>
  );
}
