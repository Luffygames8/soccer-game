// Orders for the last half hour, chosen before kick-off so that a match still takes one tap.
import type { Approach } from '../sim/rules';
import { PLAN_FROM } from '../sim/match';
import { useGame } from './common';

export function MatchPlan() {
  const { s, act } = useGame();
  const { plan } = s.clubs[s.userClub];
  const pick = (when: 'behind' | 'ahead', label: string) => (
    <label>{label}<select value={plan?.[when] ?? ''} onChange={(e) => act({ type: 'plan', when, approach: (e.target.value || null) as Approach | null })}>
      <option value="">Carry on</option><option value="attack">Attack</option><option value="balanced">Balanced</option><option value="defend">Defend</option>
    </select></label>
  );
  return (
    <>
      <div className="controls">{pick('behind', `Behind at ${PLAN_FROM}'`)}{pick('ahead', `Ahead at ${PLAN_FROM}'`)}</div>
      <p className="meta pad">Attack makes more chances at both ends. Defend makes fewer at both. Checked again at 75'.</p>
    </>
  );
}
