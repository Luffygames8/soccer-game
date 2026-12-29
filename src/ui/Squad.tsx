import { useState } from 'react';
import { FORMATIONS, type Approach } from '../sim/rules';
import { lineupProblems, members } from '../sim/squad';
import { familiarity, ovr } from '../sim/ratings';
import { Crest } from './art';
import { gbp } from '../sim/money';
import { Header, PlayerRow, RowHead, Section, Tabs, useGame } from './common';
import { MatchPlan } from './MatchPlan';
import { playerAge } from './view';
import type { Person } from '../sim/types';

const form = (p: Person) => (p.recent.form.length ? (p.recent.form.reduce((a, b) => a + b, 0) / p.recent.form.length).toFixed(1) : '—');

export function Squad() {
  const { s, act, go, tab } = useGame();
  const [view, setView] = tab('squad', 'Lineup');
  const [picking, setPicking] = useState<number | null>(null);
  const club = s.clubs[s.userClub];
  const slots = FORMATIONS[club.formation];
  const problems = lineupProblems(s, s.userClub, s.lineup);
  const picked = new Set(s.lineup);
  const rest = members(s, s.userClub, 'senior').filter((p) => !picked.has(p.id)).sort((a, b) => ovr(b) - ovr(a));
  const line = (p: Person) => p.seasons.find((l) => l.season === s.season && l.clubId === s.userClub);
  const injured = (p: Person) => p.injuredUntil > s.day;

  const heads = view === 'Lineup' ? ['OVR', 'Fit', 'Form'] : view === 'Fitness' ? ['Fit', 'Mins', 'Status'] : view === 'Contracts' ? ['Age', 'Wage', 'Ends'] : ['Starts', 'G/SV', 'A/CS'];
  const cols = (p: Person) => {
    if (view === 'Lineup') return [Math.round(ovr(p)), `${Math.round(p.fitness)}%`, form(p)];
    if (view === 'Fitness') return [`${Math.round(p.fitness)}%`, p.recent.minutes.reduce((a, b) => a + b, 0), injured(p) ? <em className="warn">✚ {p.injuredUntil - s.day}d</em> : <span className="word">Ready</span>];
    // "Ends" is the last season the contract covers. The marker says the same without colour.
    if (view === 'Contracts') return [playerAge(s, p), p.contract ? gbp(p.contract.wage) : '—', !p.contract ? '—' : p.contract.until <= s.season && !p.temporary ? <em className="warn">⚠ S{p.contract.until + 1}</em> : `S${p.contract.until + 1}`];
    const l = line(p);
    return [l?.starts ?? 0, p.role === 'GK' ? l?.saves ?? 0 : l?.goals ?? 0, p.role === 'GK' ? l?.cleanSheets ?? 0 : l?.assists ?? 0];
  };
  const ending = [...slots.map((_, i) => s.lineup[i]).filter((id) => id !== null && id !== undefined).map((id) => s.people[id!]), ...rest]
    .filter((p) => !p.temporary && p.contract && p.contract.until <= s.season).length;

  return (
    <>
      <Header title="Squad" sub={club.name}><Crest club={club} size={40} /></Header>
      <div className="controls">
        <label>Formation<select value={club.formation} onChange={(e) => act({ type: 'tactics', formation: e.target.value, approach: club.approach })}>{Object.keys(FORMATIONS).map((f) => <option key={f}>{f}</option>)}</select></label>
        <label>Approach<select value={club.approach} onChange={(e) => act({ type: 'tactics', formation: club.formation, approach: e.target.value as Approach })}><option value="balanced">Balanced</option><option value="attack">Attack</option><option value="defend">Defend</option></select></label>
      </div>
      <p className={problems.length ? 'warn pad' : 'meta pad'}>{problems[0] ?? (s.delegation.lineup ? 'Staff are picking the team. Change a player to take over.' : 'Lineup is valid.')}</p>
      <Tabs value={view} onChange={(v) => { setPicking(null); setView(v); }} items={['Lineup', 'Fitness', 'Stats', 'Contracts']} />
      {view === 'Contracts' && <p className="meta pad">{ending ? `${ending} ${ending === 1 ? 'contract ends' : 'contracts end'} this season, marked ⚠. Open a player to renew.` : 'No contract ends this season.'}{s.delegation.contracts ? ' Staff decide on the rest at season end.' : ''}</p>}
      <RowHead lead="Pos" heads={heads} />
      {slots.map((slot, i) => {
        const p = s.lineup[i] ? s.people[s.lineup[i]!] : null;
        return (
          <div key={i}>
            {p ? <PlayerRow person={p} lead={slot.label} sub={`${p.temporary ? 'Temporary cover · ' : ''}${injured(p) ? 'Injured' : familiarity(p, slot.role) > 3 ? 'Out of position' : p.role}`} cols={cols(p)} heads={heads} active={picking === i} expanded={view === 'Contracts' ? undefined : picking === i}
              onClick={() => (view === 'Contracts' ? go({ name: 'player', id: p.id }) : setPicking(picking === i ? null : i))} />
              : <button className="row" onClick={() => setPicking(i)}><span className="lead">{slot.label}</span><span className="who warn">Empty: tap to choose</span></button>}
            {picking === i && <Replacements slot={i} close={() => setPicking(null)} />}
          </div>
        );
      })}
      <Section title={`Bench and reserves (${rest.length})`}>{rest.map((p) => <PlayerRow key={p.id} person={p} lead={p.role} sub={p.temporary ? 'Temporary cover' : injured(p) ? `Injured ${p.injuredUntil - s.day} days` : undefined} cols={cols(p)} heads={heads} />)}</Section>
      <Section title="Orders for the last half hour"><MatchPlan /></Section>
      <button className="link pad" onClick={() => go({ name: 'dressing' })}>Dressing room: morale and captain</button>
      <div className="sticky">
        {s.delegation.lineup
          ? <button className="primary" onClick={() => act({ type: 'lineup', xi: s.lineup })}>Confirm lineup</button>
          : <button className="primary" onClick={() => act({ type: 'autoLineup' })}>Auto-select best XI</button>}
      </div>
    </>
  );
}

const PICK = ['OVR', 'Gap', 'Fit'];

function Replacements({ slot, close }: { slot: number; close: () => void }) {
  const { s, act, go } = useGame();
  const role = FORMATIONS[s.clubs[s.userClub].formation][slot].role;
  const current = s.lineup[slot];
  const options = members(s, s.userClub, 'senior')
    .filter((p) => p.id !== current && (role === 'GK') === (p.role === 'GK') && p.injuredUntil <= s.day)
    .sort((a, b) => ovr(b) - familiarity(b, role) - (ovr(a) - familiarity(a, role)))
    .slice(0, 6);
  const choose = (id: string) => {
    const xi = [...s.lineup];
    const at = xi.indexOf(id);
    if (at >= 0) xi[at] = current;
    xi[slot] = id;
    act({ type: 'lineup', xi });
    close();
  };
  return (
    <div className="sheet">
      {current && <button className="link" onClick={() => go({ name: 'player', id: current })}>Open profile</button>}
      {options.length > 0 ? <RowHead who="Choose a replacement" heads={PICK} /> : <p className="empty">No fit player can fill this place.</p>}
      {options.map((p) => {
        const delta = current ? Math.round(ovr(p) - ovr(s.people[current])) : 0;
        return <PlayerRow key={p.id} person={p} sub={`${s.lineup.includes(p.id) ? 'Swap · ' : ''}${p.temporary ? 'Temporary cover · ' : ''}${familiarity(p, role) > 3 ? 'Out of position' : p.role}`} cols={[Math.round(ovr(p)), delta > 0 ? `+${delta}` : delta, `${Math.round(p.fitness)}%`]} heads={PICK} onClick={() => choose(p.id)} />;
      })}
    </div>
  );
}
