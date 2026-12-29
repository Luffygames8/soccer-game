// How the squad feels, in words, and who wears the armband.
import { useRef, useState } from 'react';
import { MOODS, CAPTAIN_ROUNDS, captainChoices, captainError, dressingRoom } from '../sim/dressing';
import { appearances } from '../sim/careers';
import { Header, PlayerRow, Section, Stats, useGame } from './common';
import { name, playerAge } from './view';

export function DressingRoom() {
  const { s, act } = useGame();
  const [choosing, setChoosing] = useState(false);
  const openedAt = useRef(0);
  const room = dressingRoom(s);
  const club = s.clubs[s.userClub];
  const captain = club.captainId ? s.people[club.captainId] : null;
  const choices = captainChoices(s).filter((p) => p.id !== captain?.id);
  // The reason is the same for everyone who could be asked.
  const why = choices.length ? captainError(s, choices[0]) : 'Nobody else to choose from';
  const leaving = room.filter((x) => x.wouldLeave);
  return (
    <>
      <Header title="Dressing room" sub={club.name}>back</Header>
      {/* The second tap of a double tap on the way in would otherwise open whichever player is under the thumb. */}
      <div ref={(el) => { if (el && !openedAt.current) openedAt.current = Date.now(); }} onClickCapture={(e) => { if (Date.now() - openedAt.current < 500) e.stopPropagation(); }}>
      <Stats items={[...MOODS].reverse().map((m) => [room.filter((x) => x.mood === m).length, m])} />
      {leaving.length > 0 && <div className="card urgent"><p><b>{leaving.length === 1 ? `${name(leaving[0].person)} would` : `${leaving.length} players would`} turn down a new contract today.</b> More football, or a promise you keep, can change that.</p></div>}
      <Section title="Captain">
        {captain ? <PlayerRow person={captain} sub={`${appearances(captain, s.userClub)} league appearances for you`} cols={[playerAge(s, captain)]} /> : <p className="empty">Nobody has the armband.</p>}
        <div className="actions">
          <button className="secondary" aria-expanded={choosing} disabled={!!why} onClick={() => setChoosing(!choosing)}>{choosing ? 'Keep things as they are' : captain ? 'Change captain' : 'Name a captain'}</button>
          <p className="meta">{why ?? (captain ? `Once a season, before ${CAPTAIN_ROUNDS} rounds are played. ${captain.last} will be frustrated to lose it.` : 'A vacant armband can be filled now.')} The captain votes in the player awards and builds a legacy as a leader. It adds nothing to anyone's ability.</p>
        </div>
        {choosing && !why && <div className="sheet">{choices.slice(0, 8).map((p) => (
          <PlayerRow key={p.id} person={p} sub={`${p.role} · age ${playerAge(s, p)} · ${appearances(p, s.userClub)} apps`} onClick={() => {
            if (window.confirm(`Make ${name(p)} captain?${captain ? ` ${name(captain)} loses the armband, and you cannot change again this season.` : ''}`) && act({ type: 'captain', personId: p.id })) setChoosing(false);
          }} />
        ))}</div>}
      </Section>
      {MOODS.map((mood) => {
        const list = room.filter((x) => x.mood === mood);
        return list.length > 0 && <Section key={mood} title={`${mood} (${list.length})`}>{list.map((x) => <PlayerRow key={x.person.id} person={x.person} sub={x.reason} cols={[x.person.role]} />)}</Section>;
      })}
      </div>
    </>
  );
}
