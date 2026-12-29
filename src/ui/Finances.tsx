// Where the money is heading. A forecast only: nothing here is reserved or spent.
import { contracts, outlook, scoutingPace } from '../sim/outlook';
import { gbp } from '../sim/money';
import { COVERAGE, type Line } from '../sim/rules';
import { PlayerRow, Section, useGame } from './common';
import { count, seasonLabel } from './view';

const LINE_NAMES: Record<Line, string> = { GK: 'Goalkeepers', DEF: 'Defenders', MID: 'Midfielders', FWD: 'Forwards' };

export function FinanceOutlook() {
  const { s } = useGame();
  const o = outlook(s);
  const c = contracts(s);
  const pace = scoutingPace(s);
  const signed = (v: number) => `${v > 0 ? '+' : ''}${gbp(v)}`;
  return (
    <>
      <Section title="By season's end">
        <table className="data"><tbody>
          <tr><td className="left">Cash now</td><td>{gbp(s.clubs[s.userClub].cash)}</td></tr>
          <tr><td className="left">{o.weeksLeft} {o.weeksLeft === 1 ? 'week' : 'weeks'} of fixed income less costs</td><td>{signed(o.weeksLeft * o.weekly.net)}</td></tr>
          <tr><td className="left">{o.homeGames} home {o.homeGames === 1 ? 'match' : 'matches'} at about {gbp(o.gate)}</td><td>{signed(o.homeGames * o.gate)}</td></tr>
          {o.prize > 0 && <tr><td className="left">Prize if the table stayed as it is</td><td>{signed(o.prize)}</td></tr>}
          {o.owed > 0 && <tr><td className="left">Fees on agreed deals</td><td>{signed(-o.owed)}</td></tr>}
          {o.coming > 0 && <tr><td className="left">Fees due from agreed sales</td><td>{signed(o.coming)}</td></tr>}
          {o.wageChange !== 0 && <tr><td className="left">Wages once those deals go through</td><td>{signed(o.wageChange)}</td></tr>}
          <tr><td className="left"><b>Likely cash</b></td><td><b>{gbp(o.likely)}</b></td></tr>
        </tbody></table>
        <p className="meta pad">With the smallest crowds{o.coming > 0 ? ', no prize and no sale going through' : ' and no prize'}: {gbp(o.low)}. New transfers, contracts, scouting trips and projects would change both.</p>
        {o.later !== 0 && <p className="meta pad">Agreed deals that settle next season are not counted: {signed(o.later)}.</p>}
        {o.low < 0 && <p className="warn pad">A poor run could leave you in debt.</p>}
      </Section>
      {pace && o.weeksLeft > 0 && <Section title="If staff scouting goes on">
        {pace.cost === null
          ? <p className="meta pad">Too early to say: {count(pace.trips, 'paid trip')} in the last {count(pace.weeks, 'week')} is too little to go by.</p>
          : <>
            <p className="meta pad">{count(pace.trips, 'paid trip')} in the last {pace.weeks} weeks.</p>
            <table className="data"><tbody>
              <tr><td className="left">{o.weeksLeft} more {o.weeksLeft === 1 ? 'week' : 'weeks'} at that pace</td><td>{signed(-pace.cost)}</td></tr>
              <tr><td className="left"><b>Cash if that pace continues</b></td><td><b>{gbp(o.likely - pace.cost)}</b></td></tr>
            </tbody></table>
            <p className="meta pad">A guess, not a commitment: nothing is set aside. It counts trips you sent yourself, and staff often send fewer as the names run out.</p>
          </>}
      </Section>}
      <Section title="Each week">
        <table className="data"><tbody>
          <tr><td className="left">League money and sponsor</td><td>{signed(o.weekly.income)}</td></tr>
          <tr><td className="left">Senior wages</td><td>{signed(-o.weekly.wages)}</td></tr>
          <tr><td className="left">Staff, academy and venue</td><td>{signed(-o.weekly.overhead)}</td></tr>
          <tr><td className="left"><b>Before gates and prizes</b></td><td><b>{signed(o.weekly.net)}</b></td></tr>
        </tbody></table>
      </Section>
      <Section title="Wages by position">
        <table className="data">
          <thead><tr><th className="left">Line</th><th>Players</th><th>Needed</th><th>A week</th></tr></thead>
          <tbody>{(Object.keys(LINE_NAMES) as Line[]).map((l) => <tr key={l}><td className="left">{LINE_NAMES[l]}</td><td>{c.lines[l].players}</td><td>{COVERAGE[l]}</td><td>{gbp(c.lines[l].wages)}</td></tr>)}</tbody>
        </table>
        <p className="meta pad">Temporary match-day cover is not counted here.</p>
      </Section>
      <Section title="Highest paid">{c.earners.slice(0, 5).map((x) => <PlayerRow key={x.person.id} person={x.person} sub={`${gbp(x.wage)} a week · contract to ${seasonLabel(x.person.contract!.until).toLowerCase()}`} cols={[`${Math.round(x.share * 100)}%`]} />)}</Section>
      <Section title="Contracts ending">
        <table className="data">
          <thead><tr><th className="left">After</th><th>Players</th><th>A week</th></tr></thead>
          <tbody>{c.ends.map((e) => <tr key={e.season}><td className="left">{seasonLabel(e.season)}{e.season === s.season && <small className="under">{e.people.map((p) => p.last).join(', ')}</small>}</td><td>{e.people.length}</td><td>{gbp(e.wages)}</td></tr>)}</tbody>
        </table>
      </Section>
    </>
  );
}
