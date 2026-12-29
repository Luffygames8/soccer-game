import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createCareer, dispatch, type Command } from '../sim/commands';
import type { GameState } from '../sim/types';
import { NewerSaveError, SaveError } from '../sim/save';
import { loadCareer, rawCareer, resetTestWorld, writeCareer, type Store } from '../storage/db';
import { twoLeagueCareer } from '../sim/fixtures';
import { ClubView } from './ClubView';
import { Icon } from './art';
import { GameContext, TEST_WORLD, openRealCareer, type Route } from './common';
import { Home } from './Home';
import { Squad } from './Squad';
import { Scout } from './Scout';
import { Academy } from './Academy';
import { Club } from './Club';
import { Compare, Player } from './Player';
import { AwardPage, Feed, Match, Settings, TablePage } from './Pages';

const TABS = [['home', 'Home'], ['squad', 'Squad'], ['scout', 'Scout'], ['academy', 'Academy'], ['club', 'Club']] as const;
const freshSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
/** A test-world session reads and writes only the test database; an ordinary one only the real career. */
const STORE: Store = TEST_WORLD ? 'two-league' : 'career';
const freshWorld = () => (TEST_WORLD ? twoLeagueCareer(freshSeed()) : createCareer(freshSeed()));
const slow = new Set<Command['type']>(['play', 'advance', 'endSeason']);
/** Answers that can appear under the thumb when a slow command pauses on Home. */
const answers = new Set<Command['type']>(['answerBid', 'decide', 'declineOffers']);

export function App() {
  const [state, setState] = useState<GameState | null>(null);
  const [notice, setNotice] = useState('');
  const [blocked, setBlocked] = useState('');
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const tabs = useRef<Record<string, string>>({});
  const [, redraw] = useState(0);
  const live = useRef<GameState | null>(null);
  const lastSlow = useRef(0);
  const lastFollow = useRef(0);
  const scrolls = useRef<number[]>([]);
  const main = useRef<HTMLElement>(null);
  const restore = useRef(0);

  /** Show a career without writing it: opening or reloading must not rotate the backup. */
  const adopt = useCallback((next: GameState) => {
    live.current = next;
    setState(next);
  }, []);
  const commit = useCallback((next: GameState) => {
    adopt(next);
    // A test fixture never overwrites a real career: each session writes only its own kind of world.
    if (next.fixtureMode === (TEST_WORLD ? 'two-league' : undefined)) writeCareer(next).catch((e) => setNotice(e instanceof NewerSaveError ? e.message
      : e instanceof SaveError ? `Not saved (${e.message}). Your last good save is kept; reload to return to it.`
        : 'Could not save on this device. Export your career from Club settings.'));
  }, [adopt]);

  useEffect(() => {
    loadCareer(STORE).then(({ state: saved, warning }) => {
      if (warning) setNotice(warning);
      if (saved) adopt(saved);
      else commit(freshWorld());
    }).catch((e: Error) => setBlocked(e.message));
  }, [adopt, commit]);

  const route = stack[stack.length - 1];
  const shown = useRef(stack);
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = restore.current;
    restore.current = 0;
    // The button that was pressed is gone, so keyboard and screen reader focus moves to the new screen.
    if (shown.current !== stack && document.activeElement === document.body) main.current?.focus({ preventScroll: true });
    shown.current = stack;
  }, [stack]);

  if (blocked) return (
    <main className="screen">
      <h1>Your save was left untouched</h1><p>{blocked}</p>
      {TEST_WORLD && <div className="actions flush">
        <p className="meta">This is the test world. Your career is separate and has not been opened.</p>
        <button className="secondary" onClick={openRealCareer}>Return to my career</button>
        <button className="secondary" onClick={() => {
          if (!window.confirm('Delete the stored test world and start a new one? Your career is not affected.')) return;
          // The store refuses to write over a test world from another version, so the disposable database goes first.
          resetTestWorld().then(() => window.location.reload()).catch(() => setNotice('The test world could not be deleted.'));
        }}>Delete test world and start a new one</button>
      </div>}
      <button className="secondary" onClick={() => void rawCareer(STORE).then((text) => {
        if (!text) return;
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        Object.assign(document.createElement('a'), { href: url, download: 'career-recovery.json' }).click();
        URL.revokeObjectURL(url);
      })}>Download the stored save</button>
    </main>
  );
  if (!state) return <main className="screen"><p className="empty">Opening your career…</p></main>;

  const go = (r: Route) => {
    // Second tap of a double tap on Play: a card that has just appeared must not whisk the manager off to a player.
    if (r.name === 'player' && route.name === 'home' && Date.now() - lastSlow.current < 500) return;
    scrolls.current[stack.length - 1] = main.current?.scrollTop ?? 0;
    if (TABS.some(([t]) => t === r.name)) setStack([r]);
    else setStack([...stack, r]);
  };
  const back = () => {
    if (stack.length < 2) return;
    restore.current = scrolls.current[stack.length - 2] ?? 0;
    setStack(stack.slice(0, -1));
  };
  const act = (command: Command): GameState | null => {
    if (slow.has(command.type)) {
      if (Date.now() - lastSlow.current < 500) return null; // double tap
      lastSlow.current = Date.now();
    } else if (answers.has(command.type) && Date.now() - lastSlow.current < 500) return null; // second tap of a double tap
    // A follow-up closes its list, moving other spend buttons under the thumb: ignore an immediate second tap.
    if (command.type === 'followUp' || command.type === 'scout') {
      if (Date.now() - lastFollow.current < 500) return null;
      if (command.type === 'followUp') lastFollow.current = Date.now();
    }
    const out = dispatch(live.current!, command, state.rev);
    if (out.error) { setNotice(out.error); return null; }
    if (out.state === live.current) return null;
    setNotice('');
    commit(out.state);
    return out.state;
  };
  const tab = (key: string, initial: string): [string, (v: string) => void] =>
    [tabs.current[key] ?? initial, (v) => { tabs.current[key] = v; redraw((n) => n + 1); }];
  const newCareer = () => { tabs.current = {}; commit(freshWorld()); setStack([{ name: 'home' }]); };

  const page = () => {
    switch (route.name) {
      case 'home': return <Home />;
      case 'squad': return <Squad />;
      case 'scout': return <Scout />;
      case 'academy': return <Academy />;
      case 'club': return <Club />;
      case 'player': return <Player key={route.id} id={route.id} />;
      case 'compare': return <Compare id={route.id} other={route.other} />;
      case 'table': return <TablePage />;
      case 'club-view': return <ClubView key={route.id} id={route.id} />;
      case 'match': return <Match id={route.id} />;
      case 'feed': return <Feed />;
      case 'award': return <AwardPage id={route.id} />;
      case 'settings': return <Settings />;
    }
  };

  const root = stack[0].name;
  return (
    <GameContext.Provider value={{ s: state, act, go, back, tab, newCareer, loadState: (s) => { tabs.current = {}; commit(s); } }}>
      <div className="app">
        <main ref={main} className="screen" tabIndex={-1}>{page()}</main>
        {notice && <button className="toast" role="alert" onClick={() => setNotice('')}>{notice} <span>Dismiss</span></button>}
        <nav aria-label="Main">
          {TABS.map(([t, label]) => (
            <button key={t} aria-current={root === t ? 'page' : undefined} onClick={() => go({ name: t })}><Icon name={t} />{label}</button>
          ))}
        </nav>
      </div>
    </GameContext.Provider>
  );
}
