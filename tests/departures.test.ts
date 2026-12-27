// A club's page lists everyone who left it this season, whether or not they played for it.
import { expect, test } from 'vitest';
import { createCareer, dispatch, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { leftThisSeason } from '../src/ui/view';

test('someone released on the opening day is listed with no appearances, once, and after a reload', () => {
  const s0 = createCareer(1);
  const out = members(s0, s0.userClub, 'senior').map((p) => dispatch(s0, { type: 'release', personId: p.id })).find((r) => !r.error)!;
  const gone = out.state.transfers.at(-1)!.personId;
  const s = parseSave(serialize(out.state));
  expect(s.people[gone].seasons.some((l) => l.clubId === s.userClub)).toBe(false);
  expect(leftThisSeason(s, s.userClub).map((p) => p.id)).toEqual([gone]);
});

test('someone who played and then left is listed once, and a current member never', () => {
  let s = createCareer(1);
  for (let i = 0; i < 6; i++) s = playMatch(s);
  const played = members(s, s.userClub, 'senior').filter((p) => p.seasons.some((l) => l.season === s.season && l.apps > 0));
  const out = played.map((p) => dispatch(s, { type: 'release', personId: p.id })).find((r) => !r.error)!;
  const gone = out.state.transfers.at(-1)!.personId;
  const back = parseSave(serialize(out.state));
  const listed = leftThisSeason(back, back.userClub).map((p) => p.id);
  expect(listed.filter((id) => id === gone)).toHaveLength(1);
  expect(listed.some((id) => back.people[id].clubId === back.userClub)).toBe(false);
});
