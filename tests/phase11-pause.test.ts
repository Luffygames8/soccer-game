// The pause rule for the two decisions the browser runs do not reach: interviews and expiring contracts.
import { expect, test } from 'vitest';
import { createCareer, dispatch, must, playMatch, playSeason, settle } from './helpers';
import { pendingDecisions, expiringContracts } from '../src/sim/decisions';
import type { GameState, Story } from '../src/sim/types';

/** CONTROLLED FIXTURE: an unanswered interview after round one, due before round two. */
function withInterview(): GameState {
  const s = settle(playMatch(createCareer(4)));
  const p = Object.values(s.people).find((x) => x.clubId === s.userClub && x.squad === 'senior')!;
  const story: Story = {
    id: 'fixture-interview', day: s.day, type: 'outburst', personId: p.id, clubId: s.userClub, verified: true, headline: 'h', body: 'b', reactions: [], effects: [],
    decision: { options: [{ id: 'back', label: 'Back the player' }], deadline: s.day + 14, chosen: null },
  };
  s.stories.push(story);
  return s;
}

test('an interview that would lapse before the next match holds Play until answered', () => {
  const s = withInterview();
  expect(dispatch(s, { type: 'play' }).error).toMatch(/waiting/);
  expect(dispatch(s, { type: 'play' }).state).toBe(s);
  const answered = must(s, { type: 'decide', storyId: 'fixture-interview', choice: 'back' });
  expect(pendingDecisions(answered).some((d) => d.kind === 'interview')).toBe(false);
  expect(playMatch(answered).day).toBeGreaterThan(s.day);
});

test('delegated interviews never hold Play', () => {
  const s = must(withInterview(), { type: 'delegate', key: 'interviews', value: true });
  expect(pendingDecisions(s).some((d) => d.kind === 'interview')).toBe(false);
  expect(dispatch(s, { type: 'play' }).error).toBeNull();
});

test('with renewals in your hands, players only leave after you say so', () => {
  let s = must(createCareer(6), { type: 'delegate', key: 'contracts', value: false });
  s = settle(playSeason(s));
  const leaving = expiringContracts(s).map((p) => p.id);
  expect(leaving.length).toBeGreaterThan(0);
  let out = dispatch(s, { type: 'endSeason' });
  // The first press may only walk the calendar to the end of the year.
  if (!out.error) out = dispatch(settle(out.state), { type: 'endSeason' });
  expect(out.error).toMatch(/expiring contracts/);
  expect(out.state.season).toBe(0);
  const next = must(settle(out.state), { type: 'endSeason', letContractsLapse: true });
  expect(next.season).toBe(1);
  for (const id of leaving) expect(next.people[id].clubId).not.toBe(next.userClub);
});
