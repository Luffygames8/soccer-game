import { APPROACH, FORMATIONS, KEEPER, neutralConversion, type Line, type Slot } from './rules';
import type { Club, Duel, Fixture, GameState, MatchResult, Person, PlayerMatch, Shot, Stint, TeamStats } from './types';
import { Rng, clamp, mean } from './rng';
import { familiarity, fullName, roleScore } from './ratings';
import { available, confidenceAdj, slotScore } from './squad';

const F = { Finishing: 0, Passing: 4, Vision: 5 };

interface Side {
  clubId: string;
  onPitch: { p: Person; slot: Slot; stat: PlayerMatch; fitness: number }[];
  bench: Person[];
  subs: number;
}

const newStat = (p: Person, clubId: string, slot: Slot, started: boolean): PlayerMatch => ({
  personId: p.id, clubId, started, minutes: 0, goals: 0, assists: 0, shots: 0, onTarget: 0, chances: 0,
  duels: 0, duelsWon: 0, faced: 0, saves: 0, xgFaced: 0, conceded: 0, onPitchConceded: 0, cleanSheet: false,
  rating: 6, role: slot.role,
});

function effective(x: Side['onPitch'][number]): number {
  return roleScore(x.p.skills, x.slot.role) - familiarity(x.p, x.slot.role) - 0.08 * Math.max(0, 90 - x.fitness) + confidenceAdj(x.p);
}

/** The chance a shot on target goes in against a keeper of this effective ability. */
export function goalChance(quality: number, keeperAbility: number, rules: number): number {
  if (rules < 2) return neutralConversion(quality);
  const edge = clamp(keeperAbility - KEEPER.average, -KEEPER.span, KEEPER.span);
  return clamp(neutralConversion(quality) * Math.exp((-KEEPER.conversion * edge) / KEEPER.scale), 0, 1);
}

function lines(side: Side, rules: number) {
  const of = (l: Line) => mean(side.onPitch.filter((x) => x.slot.line === l).map(effective));
  const gk = of('GK'), def = of('DEF'), mid = of('MID'), fwd = of('FWD');
  return {
    attack: 0.6 * fwd + 0.3 * mid + 0.1 * def,
    keeper: gk,
    prevention: rules < 2 ? 0.45 * def + 0.3 * gk + 0.25 * mid : 0.45 * def + 0.25 * mid + 0.15 * gk + 0.15 * KEEPER.average,
    control: 0.6 * mid + 0.2 * fwd + 0.2 * def,
  };
}

type Lines = Omit<ReturnType<typeof lines>, 'keeper'>;
export function expectedRate(own: Lines, opp: Lines, home: boolean, tactic: number, exposure: number): number {
  const edge = (own.attack - opp.prevention) / 28 + (own.control - opp.control) / 65 + (home ? 0.1 : 0) + tactic + exposure;
  return clamp(1.25 * Math.exp(edge), 0.25, 4.5);
}

/** Minute from which a manager's plan for the score applies: the first of the two breaks for substitutions. */
export const PLAN_FROM = 60;
/** How a side is set up as a period starts. `lead` is its goals less the opponent's. */
export function approachAt(club: Club, minute: number, lead: number): Club['approach'] {
  const asked = minute < PLAN_FROM || !lead ? undefined : lead < 0 ? club.plan?.behind : club.plan?.ahead;
  return asked ?? club.approach;
}

export function simulate(s: GameState, fx: Fixture, xis: Record<string, string[]>): MatchResult {
  const rng = new Rng(s.seed, 'match', fx.id);
  const players: PlayerMatch[] = [];
  const stints: Stint[] = [];
  const shots: Shot[] = [];
  const duels: Duel[] = [];
  const goals: MatchResult['goals'] = [];
  const notes: string[] = [];

  const side = (clubId: string): Side => {
    const slots = FORMATIONS[s.clubs[clubId].formation];
    const xi = xis[clubId];
    const onPitch = xi.map((id, i) => {
      const p = s.people[id];
      const stat = newStat(p, clubId, slots[i], true);
      players.push(stat);
      return { p, slot: slots[i], stat, fitness: p.fitness };
    });
    const bench = available(s, clubId).filter((p) => !xi.includes(p.id));
    return { clubId, onPitch, bench, subs: 0 };
  };
  const sides = [side(fx.home), side(fx.away)];
  const open = new Map<string, Stint>();
  const startStint = (sd: Side, x: Side['onPitch'][number], at: number) => {
    const st = { personId: x.p.id, clubId: sd.clubId, role: x.slot.role, label: x.slot.label, from: at, to: 90 };
    open.set(x.p.id, st);
    stints.push(st);
  };
  sides.forEach((sd) => sd.onPitch.forEach((x) => startStint(sd, x, 0)));

  const controls: number[][] = [[], []];
  const switched = new Set<string>();
  for (let period = 0; period < 6; period++) {
    const at = period * 15;
    if (at === 60 || at === 75) {
      for (const sd of sides) {
        const tired = [...sd.onPitch].filter((x) => x.slot.role !== 'GK').sort((a, b) => a.fitness - b.fitness || a.p.id.localeCompare(b.p.id));
        let here = at === 60 ? 2 : 1;
        for (const out of tired) {
          if (here === 0 || sd.subs >= 3) break;
          const cover = sd.bench
            .filter((p) => p.role !== 'GK' && familiarity(p, out.slot.role) <= 3)
            .sort((a, b) => slotScore(b, out.slot) - slotScore(a, out.slot) || a.id.localeCompare(b.id))[0];
          if (!cover) continue;
          open.get(out.p.id)!.to = at;
          const stat = newStat(cover, sd.clubId, out.slot, false);
          players.push(stat);
          const x = { p: cover, slot: out.slot, stat, fitness: cover.fitness };
          sd.onPitch[sd.onPitch.indexOf(out)] = x;
          sd.bench = sd.bench.filter((p) => p !== cover);
          startStint(sd, x, at);
          sd.subs++;
          here--;
        }
      }
    }
    const ratings = sides.map((sd) => lines(sd, s.rules));
    // Set for both sides from the score as the period starts, so neither plan sees the other's goals first.
    const set = sides.map((sd) => {
      const club = s.clubs[sd.clubId];
      const lead = goals.reduce((t, g) => t + (g.clubId === sd.clubId ? 1 : -1), 0);
      const now = approachAt(club, at, lead);
      if (now !== club.approach && !switched.has(`${sd.clubId}:${now}`)) {
        switched.add(`${sd.clubId}:${now}`);
        notes.push(`${lead < 0 ? 'Behind' : 'Ahead'} after ${at} minutes, ${club.short} switched to ${{ attack: 'all-out attack', defend: 'defending', balanced: 'a balanced game' }[now]}.`);
      }
      return now;
    });
    for (let i = 0; i < 2; i++) {
      const att = sides[i], def = sides[1 - i];
      controls[i].push(ratings[i].control);
      const tactic = APPROACH[set[i]].attack;
      const exposure = APPROACH[set[1 - i]].exposure;
      const rate = expectedRate(ratings[i], ratings[1 - i], i === 0, tactic, exposure);
      const n = rng.poisson(rate / 0.12 / 6);
      for (let k = 0; k < n; k++) {
        const minute = at + rng.int(1, 15);
        const keeper = def.onPitch.find((x) => x.slot.role === 'GK')!;
        const shooter = rng.weighted(att.onPitch, (x) =>
          ({ GK: 0, DEF: 1, MID: 3, FWD: 6 })[x.slot.line] * (0.5 + x.p.skills[F.Finishing] / 100));
        const quality = rng.weighted([[0.04, 0.4], [0.12, 0.4], [0.28, 0.2]], (q) => q[1])[0];
        const onTarget = rng.chance(0.4);
        const goal = onTarget && rng.chance(goalChance(quality, ratings[1 - i].keeper, s.rules));
        const passer = rng.chance(0.7)
          ? rng.weighted(att.onPitch.filter((x) => x !== shooter), (x) => (x.slot.line === 'GK' ? 1 : (x.p.skills[F.Passing] + x.p.skills[F.Vision]) / 2) ** 2 / 100)
          : null;
        shots.push({ minute, clubId: att.clubId, shooter: shooter.p.id, passer: passer?.p.id ?? null, keeper: keeper.p.id, quality, onTarget, goal });
        shooter.stat.shots++;
        if (passer) passer.stat.chances++;
        if (onTarget) {
          shooter.stat.onTarget++;
          keeper.stat.faced++;
          // Credit stays against an average keeper, so a good one's saves show.
          keeper.stat.xgFaced += neutralConversion(quality);
          if (!goal) keeper.stat.saves++;
        }
        if (goal) {
          shooter.stat.goals++;
          keeper.stat.conceded++;
          if (passer) passer.stat.assists++;
          for (const x of def.onPitch) x.stat.onPitchConceded++;
          goals.push({ minute, clubId: att.clubId, scorer: shooter.p.id, assist: passer?.p.id ?? null });
        }
        // Descriptive duel; it never discards the shot already generated.
        const a = rng.weighted(att.onPitch.filter((x) => x.slot.role !== 'GK'), (x) => (x.slot.line === 'FWD' ? 6 : x.slot.line === 'MID' ? 3 : 1));
        const d = rng.weighted(def.onPitch.filter((x) => x.slot.role !== 'GK'), (x) => (x.slot.line === 'DEF' ? 6 : x.slot.line === 'MID' ? 3 : 1));
        const control = mean([8, 9, 10, 11].map((j) => a.p.skills[j]));
        const defending = mean([12, 13, 14, 15].map((j) => d.p.skills[j]));
        const won = rng.chance(clamp(0.5 + (control - defending) / 150, 0.15, 0.85));
        a.stat.duels++; d.stat.duels++;
        if (won) a.stat.duelsWon++; else d.stat.duelsWon++;
        duels.push({ minute, attacker: a.p.id, defender: d.p.id, attackerWon: won });
      }
    }
    for (const sd of sides) for (const x of sd.onPitch) { x.stat.minutes += 15; x.fitness -= 3; }
  }
  shots.sort((a, b) => a.minute - b.minute);
  goals.sort((a, b) => a.minute - b.minute);

  const c0 = mean(controls[0]), c1 = mean(controls[1]);
  const poss = Math.round(clamp(50 + (c0 - c1) * 0.8 + rng.uniform(-4, 4), 30, 70));
  const team = (clubId: string, possession: number): TeamStats => {
    const own = shots.filter((x) => x.clubId === clubId);
    return {
      goals: own.filter((x) => x.goal).length, shots: own.length, onTarget: own.filter((x) => x.onTarget).length,
      xg: Math.round(own.reduce((t, x) => t + x.quality, 0) * 100) / 100, possession,
    };
  };
  const home = team(fx.home, poss), away = team(fx.away, 100 - poss);
  for (const p of players) {
    const mine = p.clubId === fx.home ? home.goals : away.goals;
    const theirs = p.clubId === fx.home ? away.goals : home.goals;
    const line = FORMATIONS[s.clubs[p.clubId].formation].find((x) => x.role === p.role)?.line;
    p.cleanSheet = p.minutes >= 60 && p.onPitchConceded === 0;
    let r = 6.2 + p.goals * 0.9 + p.assists * 0.6 + p.chances * 0.12 + p.saves * 0.18 + (2 * p.duelsWon - p.duels) * 0.08;
    if (line === 'GK' || line === 'DEF') r += (p.cleanSheet ? 0.5 : 0) - p.onPitchConceded * 0.25;
    r += mine > theirs ? 0.3 : mine < theirs ? -0.3 : 0;
    p.rating = Math.round(clamp(r, 3, 10) * 10) / 10;
  }
  for (const sd of sides) if (sd.subs) notes.push(`${s.clubs[sd.clubId].short} made ${sd.subs} change${sd.subs > 1 ? 's' : ''} to fresh legs.`);
  const top = [...players].sort((a, b) => b.rating - a.rating || a.personId.localeCompare(b.personId))[0];
  notes.push(`${fullName(s.people[top.personId])} rated highest (${top.rating.toFixed(1)}).`);
  return { home, away, players, goals, stints, shots, duels, notes };
}
