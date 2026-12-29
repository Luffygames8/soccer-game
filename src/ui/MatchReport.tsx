// Why a match went the way it did. Everything is read from the stored result.
import { changes, goalMoments, halves, verdict } from '../sim/explain';
import type { Fixture } from '../sim/types';
import { Section, useGame } from './common';

const MARK = { opener: 'Opening goal', equaliser: 'Equaliser', winner: 'Winning goal' };

export function MatchStory({ f }: { f: Fixture }) {
  const { s, go } = useGame();
  // Your own match is told from your side, anyone else's from the home side.
  const club = f.away === s.userClub ? f.away : f.home;
  const lines = verdict(s, f, club);
  const goals = goalMoments(f);
  const parts = halves(f);
  const subs = changes(f).filter((x) => x.clubId === club);
  const who = (id: string) => s.people[id].last;
  /** What those who came on did, by name when two came on together. */
  const added = (ids: string[]) => ids.flatMap((id) => {
    const m = f.result!.players.find((p) => p.personId === id);
    const did = m?.goals ? `scored${m.goals > 1 ? ` ${m.goals}` : ''}` : m?.assists ? 'set up a goal' : null;
    return did ? [`${ids.length > 1 ? `; ${who(id)}` : ', and'} ${did}`] : [];
  }).join('');
  return (
    <>
      <Section title="Why it finished this way"><ul className="notes">{lines.map((x) => <li key={x}>{x}</li>)}</ul></Section>
      {goals.length > 0 && (
        <Section title="Goals">
          {goals.map((g, i) => (
            <button key={i} className="row" onClick={() => go({ name: 'player', id: g.scorer })}>
              <span className="lead">{g.minute}'</span>
              <span className="who"><b>{who(g.scorer)} · {s.clubs[g.clubId].short}</b><small>{[g.mark && MARK[g.mark], g.chance && `from a ${g.chance}`, g.assist ? `set up by ${who(g.assist)}` : 'unassisted'].filter(Boolean).join(' · ')}</small></span>
              <span className="col">{g.score[0]}–{g.score[1]}</span>
            </button>
          ))}
        </Section>
      )}
      {parts && (
        <Section title="Half by half">
          <table className="data">
            <thead><tr><th className="left">Half</th><th>{s.clubs[f.home].short}</th><th>{s.clubs[f.away].short}</th></tr></thead>
            <tbody>{parts.flatMap((p) => [
              <tr key={`${p.half}s`}><td className="left">{p.half === 1 ? 'First' : 'Second'}: shots</td><td>{p.home.shots}</td><td>{p.away.shots}</td></tr>,
              <tr key={`${p.half}x`}><td className="left">Expected goals</td><td>{p.home.xg.toFixed(2)}</td><td>{p.away.xg.toFixed(2)}</td></tr>,
            ])}</tbody>
          </table>
        </Section>
      )}
      {subs.length > 0 && (
        <Section title={`${s.clubs[club].short} changes`}>
          <ul className="notes">{subs.map((x) => <li key={x.on.join()}>{x.minute}' {x.on.map(who).join(' and ')} for {x.off.map(who).join(' and ')}{added(x.on)}</li>)}</ul>
        </Section>
      )}
    </>
  );
}
