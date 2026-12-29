// Rules 12: the scouts' advice on a player, sending scouts to watch them, and passing on them.
// Everything here is read from saved reports and your own squad, never from the player.
import { gbp } from '../sim/money';
import { agreedDeal } from '../sim/market';
import { tripDays } from '../sim/projects';
import { WATCH } from '../sim/rules';
import { advice, assignmentError, judgmentOf, lean, opinions, pastCalls, says, scoutFee, watchEnds, watchError, type Outcome, type Settled } from '../sim/scout';
import type { Call, Observation, Person } from '../sim/types';
import { Section, useGame } from './common';
import { count, dateLabel, marketView, shortName } from './view';

export const CALL_WORD: Record<Call, string> = { sign: 'sign', pass: 'pass', again: 'watch again' };
const VERDICT: Record<Call, string> = { sign: 'Sign', pass: 'Pass', again: 'Watch again' };
const span = ([lo, hi]: [number, number]) => (lo === hi ? `${lo}` : `${lo}–${hi}`);

function agreement(all: Observation[]): string | null {
  if (all.length < 2) return null;
  const unsure = all.filter((o) => o.call === 'again');
  if (unsure.length === all.length) return 'Neither scout has decided yet.';
  if (unsure.length) return `${unsure.map((o) => o.scout).join(' and ')} ${unsure.length === 1 ? 'is' : 'are'} undecided.`;
  return all.every((o) => o.call === all[0].call) ? 'Your scouts agree.' : 'Your scouts disagree.';
}

/** `closed`: they cannot be signed, so a verdict to sign or pass would be no use. */
export function AdviceCard({ person, closed }: { person: Person; closed: boolean }) {
  const { s } = useGame();
  const d = s.dossiers[person.id];
  const call = advice(s, person);
  if (!d || !call) return null;
  const all = opinions(d);
  const latest = d.observations.at(-1);
  const why = call === 'again' ? 'Too little has been seen to judge.' : call === 'sign' ? `Upside looks above your current ${person.role}.` : `Unlikely to better your current ${person.role}.`;
  const agreed = agreement(all);
  return (
    <div className="card advice">
      <h2>Scouts' advice</h2>
      {(!closed || call === 'again') && <p><b className="verdict">{VERDICT[call]}</b> {why}</p>}
      {all.map((o) => {
        const before = d.observations.filter((x) => x.scout === o.scout && x.call && x !== o).at(-1);
        return (
          <div key={o.scout} className="opinion">
            <p><b>{o.scout}</b> <small>{dateLabel(o.day)}</small></p>
            <p>Current {span(o.current)} · potential {span(o.potential)} · {says(o)}</p>
            {before && <p className="meta">Since {dateLabel(before.day)}: {before.currentMid === o.currentMid ? `estimate still ${o.currentMid}` : `estimate ${before.currentMid} to ${o.currentMid}`}, {lean(before) === lean(o) ? `still points to ${lean(o)}` : `changed from ${lean(before)} to ${lean(o)}`}.</p>}
          </div>
        );
      })}
      {agreed && <p>{agreed}</p>}
      {all[0] && all[0].call !== call && <p className="meta">{call === 'again' ? 'The last report is old, so less of it still counts.' : 'The verdict is judged against your squad today.'}</p>}
      {latest && <p className="meta">Estimate below: {latest.scout}, {dateLabel(latest.day)}.</p>}
    </div>
  );
}

/** One row a scout: watch or a single trip when free, or where they are. */
export function ScoutRows({ person, where }: { person: Person; where: string }) {
  const { s, act } = useGame();
  const id = person.id;
  const days = tripDays(s, s.userClub, where);
  const due = dateLabel(s.day + days);
  const fee = scoutFee(s, id);
  const price = fee ? gbp(fee) : 'no fee';
  const noWatch = watchError(s, id);
  const first = s.scouts.find((x) => !s.assignments.some((a) => a.scoutId === x.id));
  const scouted = !!s.dossiers[id];
  return (
    <div className="scouts">
      {s.scouts.map((sc) => {
        const a = s.assignments.find((x) => x.scoutId === sc.id);
        const here = a?.personId === id;
        const err = a ? null : assignmentError(s, sc.id, id, null);
        const single = sc !== first ? 'Single trip' : scouted ? 'Scout again' : 'Scout';
        const send = (watch: boolean) => act({ type: 'scout', scoutId: sc.id, personId: id, region: null, watch });
        return (
          <div key={sc.id} className="scout-row" role="group" aria-label={sc.name}>
            <p><b>{sc.name}</b> <small>Judgment of this player {Math.round(judgmentOf(s, sc, person) * 100)}{!a ? '' : here ? '' : ` · ${a.personId ? `watching ${s.people[a.personId].last}${a.visit ? `, visit ${a.visit} of ${WATCH.visits}` : ''}` : `touring ${a.region}`} until ${dateLabel(a.due)}`}</small></p>
            {here && <>
              <p>{a.visit ? `Watching them, visit ${a.visit} of ${WATCH.visits}` : 'On a single trip'} · report due {dateLabel(a.due)}</p>
              <button className="secondary wide" aria-label={`Recall ${sc.name}: no report, no refund`} onClick={() => act({ type: 'recall', scoutId: sc.id })}>Recall · no report, no refund</button>
              {s.delegation.scouting && <p className="meta">Your staff run the scouting. Recalling takes it back into your hands.</p>}
            </>}
            {!a && <div className="btn-row">
              {!noWatch && <button className="secondary choose" disabled={!!err} aria-label={`Watch · up to ${WATCH.visits} visits, first report ${due}, ${sc.name}`} onClick={() => send(true)}><b>Watch</b><small>up to {WATCH.visits} visits, first report {due}</small></button>}
              <button className="secondary" disabled={!!err} aria-label={`${single} · ${days} days · ${price}, ${sc.name}`} onClick={() => send(false)}><b>{single}</b><small>{days} days · {price}</small></button>
            </div>}
            {err && <p className="warn">{err}</p>}
          </div>
        );
      })}
      {first && !noWatch && !assignmentError(s, first.id, id, null) && <p className="meta">A watch would end by about {dateLabel(watchEnds(s, person))}. Another club may sign them first.</p>}
      {first && !fee && <p className="meta">No fee, scout days only.</p>}
      {first && noWatch && <p className="meta">{noWatch}.</p>}
    </div>
  );
}

/** Pass on them, or take them up again. */
export function Decision({ person }: { person: Person }) {
  const { s, act } = useGame();
  const d = s.dossiers[person.id];
  if (d?.passed !== undefined) return (
    <>
      <p><b>You passed on them, {dateLabel(d.passed)}.</b></p>
      <button className="secondary" onClick={() => act({ type: 'reopen', personId: person.id })}>Reopen</button>
    </>
  );
  if (!d?.estimate || agreedDeal(s, person.id)) return null;
  const home = s.scouts.filter((x) => s.assignments.some((a) => a.scoutId === x.id && a.personId === person.id)).map((x) => x.name);
  return (
    <>
      <button className="secondary" onClick={() => act({ type: 'pass', personId: person.id })}>Pass on them</button>
      {home.length > 0 && <p className="meta">Passing brings {home.join(' and ')} home. No report, no refund.</p>}
    </>
  );
}

const BECAME: Record<Outcome, string> = { made: 'made it', not: 'did not', open: 'not known yet' };
const WHY: Record<Settled, string> = { level: 'reached your level', regular: 'a league regular', left: 'left the game', time: 'time ran out' };

/** What each scout said before and what became of those players: counts and names, never a rating. */
export function TrackRecord() {
  const { s, go, tab } = useGame();
  const [shown, setShown] = tab('track', '');
  return (
    <div className="track">
      {s.scouts.map((sc) => {
        const all = pastCalls(s, sc.name);
        const open = shown === sc.id;
        const line = (call: 'sign' | 'pass') => {
          const of = all.filter((x) => x.call === call);
          const n = (o: Outcome) => of.filter((x) => x.outcome === o).length;
          return of.length ? `Said ${call} ${of.length}: ${(['made', 'not', 'open'] as const).filter(n).map((o) => `${n(o)} ${BECAME[o]}`).join(', ')}.` : `Said ${call}: none yet.`;
        };
        return (
          <div key={sc.id}>
            <button className="row" aria-expanded={open} disabled={!all.length} onClick={() => setShown(open ? '' : sc.id)}>
              <span className="who"><b>{sc.name}'s past calls</b><small>{all.length ? line('sign') : 'No verdicts yet.'}</small>{all.length > 0 && <small>{line('pass')}</small>}</span>
              {all.length > 0 && <span aria-hidden="true">{open ? '−' : '+'}</span>}
            </button>
            {open && <>
              {all.slice(0, 20).map((x) => (
                <button key={x.personId} className="row" onClick={() => go({ name: 'player', id: x.personId })}>
                  <span className="who"><b>{shortName(s.people[x.personId])}</b><small>Said {x.call}, {dateLabel(x.day)} · {BECAME[x.outcome]}{x.by ? `: ${WHY[x.by]}` : ''}</small></span><span aria-hidden="true">›</span>
                </button>
              ))}
              {all.length > 20 && <p className="meta pad">The 20 most recent of {all.length}.</p>}
              <p className="meta pad">Made it: reached the level you needed at your club, or played 900 league minutes in a season, at any clubs. For players who had already played senior football, only your own club can show it.</p>
            </>}
          </div>
        );
      })}
    </div>
  );
}

/** Your report beside the public record, for a senior at another club. */
export function MarketCard({ person }: { person: Person }) {
  const { s } = useGame();
  const v = marketView(s, person);
  if (!v) return null;
  return (
    <Section title="Your view and theirs">
      <div className="pad">
        <p>Your report {v.mine[0]}–{v.mine[1]} · their public record suggests {v.low}–{v.high}</p>
        <p><b>{v.edge > 0 ? 'You rate them above their record. Others may not have noticed.' : v.edge < 0 ? 'Their record flatters them, going by your report.' : 'Your report and their record tell much the same story.'}</b></p>
        {v.price && <p className="meta">On their record alone, a price of {gbp(v.price[0])}–{gbp(v.price[1])} would look usual.</p>}
        <p className="meta">The public side goes by {count(v.seen.apps, 'league appearance')} ({v.seen.minutes} minutes) in the last three seasons, with recent minutes counting more, their age{v.seen.club ? ` and ${s.season ? `where ${s.clubs[v.seen.club].short} finished last season` : `${s.clubs[v.seen.club].short}'s standing`}` : ''}. Match marks are left out.{v.seen.thin ? ' There is little recent football to go on, so the range is wide.' : ''}</p>
      </div>
    </Section>
  );
}
