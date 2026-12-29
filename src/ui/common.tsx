import { createContext, useContext, type KeyboardEvent, type ReactNode } from 'react';
import type { Command } from '../sim/commands';
import type { GameState, Person } from '../sim/types';
import { Icon, Portrait } from './art';
import { playerAge } from './view';

export type Route =
  | { name: 'home' } | { name: 'squad' } | { name: 'scout' } | { name: 'academy' } | { name: 'club' }
  | { name: 'player'; id: string } | { name: 'compare'; id: string; other?: string } | { name: 'table' }
  | { name: 'match'; id: string } | { name: 'club-view'; id: string } | { name: 'feed' } | { name: 'preview' } | { name: 'world' } | { name: 'club-history'; id: string } | { name: 'dressing' } | { name: 'award'; id: string } | { name: 'settings' };

/** Whether this session is the two-league test world, chosen by the address so that a reload stays in it. */
export const TEST_WORLD = new URLSearchParams(window.location.search).get('fixture') === 'two-league';
export const openTestWorld = () => window.location.assign('?fixture=two-league');
export const openRealCareer = () => window.location.assign(window.location.pathname);

export interface Ctx {
  s: GameState;
  act: (c: Command) => GameState | null;
  go: (r: Route) => void;
  back: () => void;
  tab: (key: string, initial: string) => [string, (v: string) => void];
  newCareer: () => void;
  loadState: (s: GameState) => void;
}
export const GameContext = createContext<Ctx>(null!);
export const useGame = () => useContext(GameContext);

export function Header({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  const { back } = useGame();
  return (
    <header className="header">
      {children === 'back' ? <button className="icon-btn" onClick={back} aria-label="Back"><Icon name="back" /></button> : children}
      <div><h1>{title}</h1>{sub && <p className="meta">{sub}</p>}</div>
    </header>
  );
}

export function Tabs({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: string[] }) {
  // One stop for the keyboard; the arrow keys move between tabs.
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const at = items.indexOf(value);
    const to = { ArrowRight: (at + 1) % items.length, ArrowLeft: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onChange(items[to]);
    (e.currentTarget.children[to] as HTMLElement).focus();
  };
  return (
    <div className="tabs" role="tablist" onKeyDown={move}>
      {items.map((i) => <button key={i} role="tab" aria-selected={value === i} tabIndex={value === i ? 0 : -1} onClick={() => onChange(i)}>{i}</button>)}
    </div>
  );
}

export const Section = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section><div className="section-head"><h2>{title}</h2>{action}</div>{children}</section>
);

export const Stats = ({ items }: { items: [ReactNode, string][] }) => (
  <dl className="stats">{items.map(([v, l]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>
);

/** Column headings, read out beside each figure by a screen reader. `tight` fits four short columns on a narrow phone. */
export const RowHead = ({ lead, who = 'Player', heads, tight }: { lead?: string; who?: string; heads: string[]; tight?: boolean }) => (
  <div className={`row head${tight ? ' tight' : ''}`} aria-hidden="true">{lead && <span className="lead">{lead}</span>}<span className="who">{who}</span><span className="cols">{heads.map((h) => <span key={h} className="col">{h}</span>)}</span></div>
);

export function PlayerRow({ person, lead, sub, cols, heads, tight, active, expanded, onClick }: { person: Person; lead?: ReactNode; sub?: ReactNode; cols?: ReactNode[]; heads?: string[]; tight?: boolean; active?: boolean; expanded?: boolean; onClick?: () => void }) {
  const { s, go } = useGame();
  return (
    <button className={`row${active ? ' active' : ''}${tight ? ' tight' : ''}`} aria-expanded={expanded} data-player={person.id} onClick={onClick ?? (() => go({ name: 'player', id: person.id }))}>
      {lead !== undefined && <span className="lead">{lead}</span>}
      <Portrait person={person} years={playerAge(s, person)} club={person.clubId ? s.clubs[person.clubId] : null} />
      <span className="who"><b>{person.first[0]}. {person.last}</b>{sub && <small>{sub}</small>}</span>
      {cols && <span className="cols">{cols.map((c, i) => <span key={i} className="col">{heads && <span className="sr">{heads[i]} </span>}{c}</span>)}</span>}
    </button>
  );
}
