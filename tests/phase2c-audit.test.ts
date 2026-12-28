// Regressions from the integrated Phase 2C audit.
import { expect, test } from 'vitest';
import { createCareer, fullSeason, must, playMatch } from './helpers';
import { graduates } from '../src/sim/careers';
import { move } from '../src/sim/market';
import { members } from '../src/sim/squad';
import { TALK } from '../src/sim/rules';

test('a minutes promise is met by picking the player, however early they are substituted', () => {
  for (const seed of [1, 2, 3]) {
    let s = createCareer(seed);
    // Lowest ids come off first among equally tired players: the worst case for a promise.
    const player = members(s, s.userClub, 'senior').filter((p) => p.role !== 'GK').sort((a, b) => a.id.localeCompare(b.id))[0];
    (s.pledges ??= []).push({ id: 'audit', personId: player.id, clubId: s.userClub, kind: 'minutes', made: s.day, roundsLeft: TALK.rounds, minutes: 0, status: 'open' });
    for (let i = 0; i < TALK.rounds; i++) s = playMatch(s);
    expect(s.pledges!.find((x) => x.id === 'audit')!.status, `seed ${seed}`).toBe('kept');
  }
});

test('a focus set on the older rules is still there after the staff plans arrive', () => {
  let s = { ...createCareer(1), rules: 4 };
  const kid = members(s, s.userClub, 'academy')[0];
  s = must(s, { type: 'focus', personId: kid.id, focus: 'M' });
  s = playMatch(fullSeason(s));
  if (s.people[kid.id].clubId === s.userClub) expect(s.people[kid.id]).toMatchObject({ focus: 'M', planOwn: true });
});

test('a young player signed straight to the first team is not counted as an academy graduate', () => {
  const s = createCareer(1);
  const p = Object.values(s.people).find((x) => x.squad === 'pool')!;
  p.born = s.day - 19 * 364;
  move(s, p, s.userClub, 'senior', 0);
  s.milestones.push({ id: 'm-audit', day: s.day, personId: p.id, clubId: s.userClub, type: 'signed', text: 'Joined the club' });
  p.trainingDays[s.userClub] = 100;
  move(s, p, null, 'free', 0);
  expect(graduates(s).map((x) => x.id)).not.toContain(p.id);
});
