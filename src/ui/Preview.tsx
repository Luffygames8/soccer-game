// The next opponent, from the public record. No ability is shown or implied.
import { preview } from '../sim/preview';
import { nextFixture } from '../sim/season';
import { DOMESTIC, leagueOf } from '../sim/leagues';
import { Crest } from './art';
import { Header, PlayerRow, Section, Stats, useGame } from './common';
import { MatchPlan } from './MatchPlan';
import { dateLabel, ordinal } from './view';

export function PreviewPage() {
  const { s, go } = useGame();
  const f = nextFixture(s);
  if (!f) return <><Header title="Match preview">back</Header><p className="empty">No match is left this season.</p></>;
  const v = preview(s, f);
  const club = s.clubs[v.clubId];
  const outcome = (m: (typeof v.meetings)[number]) => {
    const [us, them] = m.home === s.userClub ? m.score : [m.score[1], m.score[0]];
    return us > them ? 'Won' : us < them ? 'Lost' : 'Drew';
  };
  return (
    <>
      <Header title={`${v.home ? 'Home to' : 'Away to'} ${club.short}`} sub={`Round ${f.round + 1} · ${dateLabel(f.day)}`}>back</Header>
      <Stats items={[[v.played ? ordinal(v.rank) : '—', 'Position'], [v.attackRank ? ordinal(v.attackRank) : '—', 'Goals scored'], [v.defenceRank ? ordinal(v.defenceRank) : '—', 'Fewest let in']]} />
      <Section title="How they play" action={<Crest club={club} size={28} />}>
        <ul className="notes">
          <li>Shape: {v.formation}, {club.approach} approach.</li>
          <li>Last five: {v.row.form.slice(-5).join(' ') || 'no matches yet'}.</li>
          {v.played > 0 && <li>{v.row.gf} scored and {v.row.ga} let in over {v.played} {v.played === 1 ? 'match' : 'matches'}.</li>}
        </ul>
        <button className="link pad" onClick={() => go({ name: 'club-history', id: v.clubId })}>Honours and records</button>
      </Section>
      {v.scorers.length > 0 && (
        <Section title="Players to watch">
          {v.scorers.map((x) => <PlayerRow key={x.person.id} person={x.person} sub={`${x.person.role} · goals this season`} cols={[x.goals]} />)}
        </Section>
      )}
      {v.missing.length > 0 && <Section title="Regulars out injured">{v.missing.map((p) => <PlayerRow key={p.id} person={p} sub={p.role} />)}</Section>}
      <Section title="Recent meetings">
        {v.meetings.map((m) => (
          <button key={m.fixtureId} className="row" onClick={() => go({ name: 'match', id: m.fixtureId })}>
            <span className="who"><b>{s.clubs[m.home].short} {m.score[0]}–{m.score[1]} {s.clubs[m.away].short}</b><small>{dateLabel(m.day)}</small></span><span className="col">{outcome(m)}</span>
          </button>
        ))}
        {!v.meetings.length && <p className="empty">No meeting this season or last.</p>}
      </Section>
      {leagueOf(s, v.clubId) === DOMESTIC && <Section title="Your match plan"><MatchPlan /></Section>}
    </>
  );
}
