// A player's recorded story. Everything here comes from the save: nothing is rolled or changed.
import { timeline, type Moment } from '../sim/careers';
import { YEAR } from '../sim/rules';
import type { GameState, Person } from '../sim/types';
import { Section, Stats } from './common';
import { dateLabel, seasonLabel } from './view';

/** The timeline as a screen may show it: other clubs' sale prices are the seller's secret. */
export function story(s: GameState, p: Person): Moment[] {
  return timeline(s, p).map((m) => {
    const ours = m.type === 'transfer' && s.transfers.some((t) => t.personId === p.id && t.day === m.day && (t.from === s.userClub || t.to === s.userClub));
    return m.type === 'transfer' && !ours ? { ...m, text: m.text.replace(/ for £.*$/, ' · fee undisclosed') } : m;
  });
}

const PATHS: Record<string, string> = {
  star: 'M12 3l2.7 5.6 6.1.8-4.500 4.2 1.100 6.100L12 16.800l-5.400 2.900 1.100-6.100-4.500-4.200 6.100-.8z',
  trophy: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 4 3.500 4M17 6h3c0 3-1 4-3.500 4M12 14v4M8 20h8',
  plaque: 'M5 21V9a7 7 0 0 1 14 0v12zM9 12h6M9 16h6',
  ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8.500l3.300 2.400-1.300 3.900h-4l-1.300-3.900z',
  shirt: 'M8 4L3 8l2.500 3.500L7 10.500V20h10v-9.500l1.500 1L21 8l-5-4c-1 2.500-7 2.500-8 0z',
  rise: 'M4 17l6-6 4 4 6-8M15 7h5v5',
  eye: 'M2 12s3.500-6 10-6 10 6 10 6-3.500 6-10 6-10-6-10-6zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  move: 'M4 12h15M13 6l6 6-6 6',
  dot: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
};

/** Orange marks a turning point on the pitch, copper an honour. Shape and weight say the same without colour. */
const LOOK: Record<string, [icon: string, tone?: 'key' | 'honour']> = {
  debut: ['shirt', 'key'], firstgoal: ['ball', 'key'], breakthrough: ['rise', 'key'],
  award: ['star', 'honour'], 'award-youth': ['star', 'honour'], 'academy-honour': ['star', 'honour'],
  title: ['trophy', 'honour'], induction: ['plaque', 'honour'],
  goals: ['ball'], hattrick: ['ball'], discovery: ['eye'], signed: ['move'], transfer: ['move'], move: ['move'],
};

const Mark = ({ icon }: { icon: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={PATHS[icon]} /></svg>
);

/** Totals over every stored league season, then the moments in the order they happened. */
export function CareerStory({ s, person }: { s: GameState; person: Person }) {
  const moments = story(s, person);
  const sum = (of: (l: Person['seasons'][number]) => number) => person.seasons.reduce((t, l) => t + of(l), 0);
  const keeper = person.role === 'GK';
  const seasons = [...new Set(moments.map((m) => Math.floor(m.day / YEAR)))];
  return (
    <>
      <Section title="Career totals (league)">
        <Stats items={[[sum((l) => l.apps), 'Apps'],
          [sum((l) => (keeper ? l.saves : l.goals)), keeper ? 'Saves' : 'Goals'],
          [sum((l) => (keeper ? l.cleanSheets : l.assists)), keeper ? 'Clean sheets' : 'Assists']]} />
      </Section>
      <Section title="Career story">
        {seasons.map((season) => (
          <div key={season}>
            <h3 className="sub-head">{seasonLabel(season)}</h3>
            <ol className="timeline story">
              {moments.filter((m) => Math.floor(m.day / YEAR) === season).map((m, i) => {
                const [icon, tone] = LOOK[m.type] ?? ['dot'];
                return (
                  <li key={i} className={tone ?? ''}>
                    <Mark icon={icon} />
                    <span>{m.text}{season >= 0 && <small className="under">{dateLabel(m.day)}</small>}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
        {!moments.length && <p className="empty">Nothing recorded yet.</p>}
      </Section>
    </>
  );
}
