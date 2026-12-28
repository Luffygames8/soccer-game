import { useRef, useState } from 'react';
import { FAMILIES, FAMILY_NAMES, PLAN_NAMES, RETRAIN, ROLE_NAMES, ROLE_WEIGHTS, ROLES, type Family, type Role } from '../sim/rules';
import { planned, retrainError, retrainRounds, staffPlan } from '../sim/plans';
import type { Person } from '../sim/types';
import { familyMean } from '../sim/ratings';
import { Section, useGame } from './common';
import { dateLabel, seasonLabel } from './view';

export const planName = (p: Person, f: Family | null) => (f ? PLAN_NAMES[p.role][f] ?? FAMILY_NAMES[f] : 'Balanced');
const lower = (r: Role) => ROLE_NAMES[r].toLowerCase();
export const percent = (p: Person) => Math.floor((p.retrain?.done ?? 0) * 100);
// Whole points only: finer steps would show a breakthrough, a stall or a ceiling as it happened.
const whole = (tenths: number) => Math.round(tenths / 10);
const signed = (from: number, to: number) => { const d = whole(to) - whole(from); return `${d > 0 ? '+' : ''}${d}`; };
/** Ability change over this season's training, or a dash before any. */
export function seasonChange(p: Person, season: number): string {
  const row = p.growthLog?.find((x) => x[0] === season);
  return row ? signed(row[1], row[2]) : '—';
}

export function Progress({ person }: { person: Person }) {
  const role = person.retrain!.role;
  return (
    <span className="bar plan-bar" role="progressbar" aria-label={`Learning ${lower(role)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(person)}>
      <i style={{ width: `${percent(person)}%` }} />
    </span>
  );
}

/** The focused skill group beside another the position uses, as whole levels then and now. */
function Tradeoff({ person: p }: { person: Person }) {
  const { s } = useGame();
  const since = p.skillStart?.season === s.season && p.skillStart.focus === p.focus ? p.skillStart : null;
  const then = since?.means;
  if (!p.focus) return <p className="meta pad">Choose a focus to compare it with another part of their game.</p>;
  if (!since || !then) return <p className="meta pad">A before and after comparison appears after their next training.</p>;
  const other = FAMILIES.filter((f) => f !== p.focus).sort((a, b) => ROLE_WEIGHTS[p.role][b] - ROLE_WEIGHTS[p.role][a])[0];
  return (
    <div className="pad" role="group" aria-label="Focus before and after">
      {[p.focus, other].map((f) => (
        <p key={f}><b>{planName(p, f)}</b> <span className="meta">{f === p.focus ? 'your focus' : 'trained less'}</span> · {then[FAMILIES.indexOf(f)]} → {Math.round(familyMean(p.skills, f))}</p>
      ))}
      <p className="meta">Measured from before their training on {dateLabel(since.day)}.</p>
    </div>
  );
}

function History({ person }: { person: Person }) {
  const { s } = useGame();
  const rows = [...(person.growthLog ?? [])].reverse();
  const most = Math.max(50, ...rows.map((r) => Math.abs(r[2] - r[1])));
  const learned = s.milestones.filter((m) => m.personId === person.id && m.type === 'retrained').sort((a, b) => b.day - a.day);
  return (
    <>
      <h3 className="sub-head">Progress</h3>
      {rows.map(([season, from, to]) => (
        <div key={season} className="growth">
          <span>{seasonLabel(season)}{season === s.season ? ' so far' : ''}</span>
          <span className="bar" aria-hidden="true"><i className={to < from ? 'down' : undefined} style={{ width: `${(Math.abs(to - from) / most) * 100}%` }} /></span>
          <span>{whole(from)} → {whole(to)}</span>
          <b>{signed(from, to)}</b>
        </div>
      ))}
      {rows.length > 0 ? <p className="meta pad">Ability from the first to the latest training of each season at this club.</p>
        : <p className="empty">Progress appears after their next training here.</p>}
      {learned.length > 0 && <ul className="timeline">{learned.map((m) => <li key={m.id}><b>{seasonLabel(Math.floor(m.day / 364))}</b> {m.text}</li>)}</ul>}
    </>
  );
}

/** For the manager's own senior and academy players. */
export function DevelopmentPlan({ person: p }: { person: Person }) {
  const { s, act } = useGame();
  const [target, setTarget] = useState('');
  const second = useRef<HTMLDivElement>(null);
  const advice = useRef<HTMLDivElement>(null);
  /** The pressed button is replaced by the result, so keyboard focus moves to the part that changed. */
  const focusOn = (el: { current: HTMLDivElement | null }) => requestAnimationFrame(() => el.current?.focus({ preventScroll: true }));
  if (!planned(s)) return (
    <Section title="Development plan">
      <p className="pad">Full development plans start next season. You can still set a focus now.</p>
      <div className="controls"><label>Training focus<select value={p.focus ?? ''} onChange={(e) => act({ type: 'focus', personId: p.id, focus: (e.target.value || null) as Family | null })}>
        <option value="">Balanced</option>
        {(Object.keys(PLAN_NAMES[p.role]) as Family[]).map((f) => <option key={f} value={f}>{planName(p, f)}</option>)}
      </select></label></div>
    </Section>
  );
  const id = p.id;
  const plan = staffPlan(s, p);
  const following = !p.planOwn && p.focus === plan.focus && (p.retrain?.role ?? null) === plan.retrain;
  const families = Object.keys(PLAN_NAMES[p.role]) as Family[];
  const open = ROLES.filter((r) => !retrainError(s, p, r));
  const chosen = open.find((r) => r === target);
  const left = p.retrain ? Math.ceil((1 - p.retrain.done) * retrainRounds(p.role, p.retrain.role)) : 0;
  const cost = `It takes a quarter of their growth, and they are slightly weaker at ${lower(p.role)} until it is done.`;
  const stop = () => {
    if (window.confirm(`Stop learning ${lower(p.retrain!.role)}? The ${percent(p)}% progress is lost.`) && act({ type: 'retrain', personId: id, role: null })) focusOn(second);
  };
  return (
    <Section title="Development plan">
      <p className="pad"><b>{p.planOwn ? 'Set by you.' : 'In the staff’s hands.'}</b> <span className="meta">{p.planOwn ? 'Staff leave it alone.'
        : s.delegation.training ? 'They review it at the first training of each season.' : 'Season reviews are off, so it stays as it is.'}</span></p>

      <h3 className="sub-head">Training focus</h3>
      <p className="meta pad">A focus moves growth between skills. It adds none.</p>
      <div role="group" aria-label="Training focus">
        {[null, ...families].map((f) => (
          <button key={f ?? 'balanced'} className="choice" aria-pressed={p.focus === f} onClick={() => act({ type: 'focus', personId: id, focus: f })}>
            <b>{planName(p, f)}{p.focus === f ? ' ✓' : ''}</b>
            <small>{f ? `More ${FAMILY_NAMES[f].toLowerCase()} growth, less everywhere else.` : 'Growth spread evenly across what the position uses.'}</small>
          </button>
        ))}
      </div>
      <Tradeoff person={p} />

      <h3 className="sub-head">Second position</h3>
      <div ref={second} tabIndex={-1} role="group" aria-label="Second position">
      {p.retrain ? (
        <div className="pad">
          <p><b>Learning {lower(p.retrain.role)} · {percent(p)}%</b></p>
          <Progress person={p} />
          <p className="meta">About {left} fit {left === 1 ? 'round' : 'rounds'} left, fewer with match minutes there. {cost}</p>
          <button className="secondary wide" onClick={stop}>Stop position training</button>
        </div>
      ) : open.length ? (
        <div className="pad">
          <div className="controls flush">
            <label>New position<select value={chosen ?? ''} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Choose a position</option>
              {open.map((r) => <option key={r} value={r}>{ROLE_NAMES[r]} · about {retrainRounds(p.role, r)} rounds</option>)}
            </select></label>
          </div>
          <p className="meta">{cost} Rounds count while fit; match minutes there count double.</p>
          <button className="secondary wide" disabled={!chosen} onClick={() => { if (act({ type: 'retrain', personId: id, role: chosen! })) { setTarget(''); focusOn(second); } }}>Start position training</button>
        </div>
      ) : (
        <p className="meta pad">{p.role === 'GK' ? 'Goalkeepers stay in goal.' : p.secondary.length >= RETRAIN.maxSecondary ? 'They already cover two other positions.' : 'No position to learn.'}</p>
      )}
      </div>

      <div ref={advice} tabIndex={-1} role="group" aria-label="Staff recommendation" className="card">
        <p><b>Staff recommend:</b> {planName(p, plan.focus)} focus{plan.retrain ? `, ${p.retrain ? 'keep learning' : 'learn'} ${lower(plan.retrain)}` : ''}.</p>
        {/* The staff's reason is about the second position whenever there is one; for training already under way it may not be theirs. */}
        <p className="meta">{p.retrain ? 'Finish the position training under way.' : plan.why}</p>
        {following ? <p className="meta">✓ Following the staff plan.</p>
          : <button className="secondary wide" onClick={() => { if (act({ type: 'staffPlan', personId: id })) focusOn(advice); }}>Use staff plan</button>}
      </div>

      <History person={p} />
    </Section>
  );
}
