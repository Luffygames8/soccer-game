// Players without a club the staff know of. What each row shows comes from releasedPlayers and your own files.
import { releasedPlayers, type Released } from '../sim/released';
import { PlayerRow, useGame } from './common';
import { ability, playerAge } from './view';

const WHY: Record<Released['why'], string> = {
  yours: 'Used to be at your club', report: 'You have a report', shortlist: 'On your shortlist', leader: 'Among last season’s academy leaders', senior: 'Recent senior football', desk: 'Known to your scouting desk',
};
const FEW = 12;
const record = ({ apps, goals }: { apps: number; goals: number }, where: string) => (apps ? ` · ${apps} ${where} ${apps === 1 ? 'app' : 'apps'}${goals ? `, ${goals} ${goals === 1 ? 'goal' : 'goals'}` : ''}` : '');

export function ReleasedList() {
  const { s, tab } = useGame();
  const [shown, setShown] = tab('released', 'few');
  const list = releasedPlayers(s);
  return (
    <>
      <p className="meta pad">Players without a club your staff know of, youngest first. Open one to watch or sign them. Other clubs can move first.</p>
      {list.length > 0 && <div className="row head"><span className="who">Player</span><span className="col">Est.</span><span className="col wide-col">Pot.</span><span className="col">Seen</span></div>}
      {(shown === 'all' ? list : list.slice(0, FEW)).map((x) => {
        const a = ability(s, x.p);
        return <PlayerRow key={x.p.id} person={x.p} sub={<>{playerAge(s, x.p)} · {x.p.role}{x.club && x.why !== 'yours' ? ` · last at ${s.clubs[x.club].short}` : ''}{record(x.senior, 'senior')}{record(x.academy, 'academy')}<br />{WHY[x.why]}</>}
          cols={[a.currentLabel, <span className="range">{a.potentialLabel}</span>, a.knowledge === null ? 'none' : `${Math.round(a.knowledge * 100)}%`]} />;
      })}
      {list.length > FEW && <button className="link pad" aria-expanded={shown === 'all'} onClick={() => setShown(shown === 'all' ? 'few' : 'all')}>{shown === 'all' ? 'Show fewer' : `Show all ${list.length}`}</button>}
      {!list.length && <p className="empty">Nobody your staff know of is without a club. Names appear when contracts end and academies release players.</p>}
    </>
  );
}
