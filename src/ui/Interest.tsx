// Other clubs' recruitment as public news. Everything shown comes from publicInterest and nothing else from the clubs' books.
import { sameMarket } from '../sim/leagues';
import { windowOpen } from '../sim/market';
import { publicInterest, type PublicInterest } from '../sim/recruit';
import { ROLE_NAMES, WINDOWS, YEAR } from '../sim/rules';
import type { Person } from '../sim/types';
import { Section, useGame } from './common';
import { dateLabel, shortName } from './view';

const REASON: Record<PublicInterest['reason'], string> = {
  gap: 'Short of cover', expiry: 'Contract running out', age: 'Ageing first choice', upgrade: 'Looking to improve', prospect: 'After a young player', cover: 'Signed for cover',
};
const STATUS: Record<PublicInterest['status'], string> = { looking: 'Still looking', offer: 'Offer made', signed: 'Signed', 'no agreement': 'No agreement' };
const FEW = 3;
const second = (day: number) => day % YEAR >= WINDOWS[1][0];

/** A few rows until asked for the rest. The choice is kept, so Back returns to the same list. */
function News({ title, list, at, ownClub }: { title: string; list: PublicInterest[]; at: string; ownClub?: boolean }) {
  const { s, go, tab } = useGame();
  const [shown, setShown] = tab(`interest:${at}`, 'few');
  const live = (day: number) => windowOpen(s) && second(day) === second(s.day);
  if (!list.length) return null;
  return (
    <Section title={title}>
      {(shown === 'all' ? list : list.slice(0, FEW)).map((x) => {
        const club = s.clubs[x.clubId];
        const p = x.personId && at !== `player:${x.personId}` ? s.people[x.personId] : null;
        const role = ROLE_NAMES[x.role];
        // The club's page keeps its own limits on what a rival gives away.
        const page = !ownClub && x.clubId !== s.userClub;
        const text = (
          <>
            <b>{ownClub ? role : `${club.name} · ${role}`}</b>
            <small>{REASON[x.reason]}{x.reason === 'cover' ? '' : ` · ${x.status === 'looking' && !live(x.day) ? 'Nobody signed' : STATUS[x.status]}`} · {dateLabel(x.day)}</small>
            {p && <small className="named">{shortName(p)} ›</small>}
            {x.personId && !p && <small className="about">For this player</small>}
          </>
        );
        return (
          <div key={x.id} className="row news">
            {p ? <button className="who" onClick={() => go({ name: 'player', id: p.id })}>{text}</button> : <span className="who">{text}</span>}
            {page && <button className="secondary" aria-label={`${club.name}: results and squad`} onClick={() => go({ name: 'club-view', id: x.clubId })}>Club</button>}
          </div>
        );
      })}
      {list.length > FEW && <button className="link pad" aria-expanded={shown === 'all'} onClick={() => setShown(shown === 'all' ? 'few' : 'all')}>{shown === 'all' ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </Section>
  );
}

export function ScoutInterest() {
  const { s } = useGame();
  return <News title="Rival business" list={publicInterest(s)} at="scout" />;
}

export function ClubInterest({ clubId }: { clubId: string }) {
  const { s } = useGame();
  return <News title="Recruitment" list={publicInterest(s).filter((x) => x.clubId === clubId)} at={`club:${clubId}`} ownClub />;
}

/** Who is in the market for this player's position in the open window, and any offer or signing that names them. */
export function PlayerInterest({ person }: { person: Person }) {
  const { s } = useGame();
  const list = publicInterest(s).filter((x) => x.personId === person.id
    || (person.squad !== 'pool' && person.squad !== 'academy' && (x.status === 'looking' || x.status === 'no agreement') && x.role === person.role && x.clubId !== person.clubId
      && windowOpen(s) && second(x.day) === second(s.day) && sameMarket(s, x.clubId, person)));
  // Anything naming them comes first, so it is never folded away.
  const named = (x: PublicInterest) => Number(x.personId === person.id);
  return <News title="Rival business" list={list.sort((a, b) => named(b) - named(a))} at={`player:${person.id}`} />;
}
