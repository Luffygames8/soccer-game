import { FAMILY_NAMES } from '../sim/rules';
import { members } from '../sim/squad';
import { ovr } from '../sim/ratings';
import { promoteError } from '../sim/market';
import { Stadium } from './art';
import { Header, PlayerRow, Stats, Tabs, useGame } from './common';
import { ability, playerAge } from './view';

export function Academy() {
  const { s, go, tab } = useGame();
  const [view, setView] = tab('academy', 'Prospects');
  const kids = members(s, s.userClub, 'academy').sort((a, b) => ovr(b) - ovr(a));
  const seniors = members(s, s.userClub, 'senior');
  const bar = [...seniors].sort((a, b) => ovr(b) - ovr(a))[17];
  const ready = kids.filter((p) => bar && ovr(p) >= ovr(bar) - 4);
  const alumni = Object.values(s.people).filter((p) => (p.trainingDays[s.userClub] ?? 0) > 0 && p.clubId !== s.userClub && s.transfers.some((t) => t.personId === p.id && t.from === s.userClub));
  return (
    <>
      <Header title="Academy" />
      <Stadium club={s.clubs[s.userClub]} training />
      <Stats items={[[`${kids.length}/12`, 'Players'], [ready.length, 'Ready'], [alumni.length, 'Alumni away']]} />
      <Tabs value={view} onChange={setView} items={['Prospects', 'Training', 'Alumni']} />
      {view === 'Prospects' && <>
        <div className="row head"><span className="who">Player</span><span className="col">Age</span><span className="col">OVR</span><span className="col wide-col">Pot.</span></div>
        {kids.map((p) => <PlayerRow key={p.id} person={p} sub={p.role} cols={[playerAge(s, p), Math.round(ovr(p)), <span className="range">{ability(s, p).potentialLabel}</span>]} />)}
        {kids[0] && <p className="note">Coach: {ready[0] ? `${ready[0].last} could handle senior minutes.` : `${kids[0].last} leads the group but needs more time.`}</p>}
        {!kids.length && <p className="empty">New players arrive at the end of each season. You can also sign trialists from Scout.</p>}
        {kids[0] && <div className="sticky"><button className="primary" disabled={!!promoteError(s, ready[0] ?? kids[0])} onClick={() => go({ name: 'player', id: (ready[0] ?? kids[0]).id })}>Review promotion</button></div>}
      </>}
      {view === 'Training' && <>
        <div className="row head"><span className="who">Player</span><span className="col wide-col">Plan</span><span className="col">Mins</span></div>
        {kids.map((p) => <PlayerRow key={p.id} person={p} sub={p.role} cols={[<span className="range">{p.focus ? FAMILY_NAMES[p.focus] : 'Balanced'}</span>, p.recent.minutes.reduce((a, b) => a + b, 0)]} />)}
      </>}
      {view === 'Alumni' && <>
        {alumni.map((p) => <PlayerRow key={p.id} person={p} sub={p.clubId ? s.clubs[p.clubId].short : p.squad === 'retired' ? 'Retired' : 'Unattached'} cols={[playerAge(s, p)]} />)}
        {!alumni.length && <p className="empty">Graduates who move on will be followed here.</p>}
      </>}
    </>
  );
}
