import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createCareer, dispatch, type Command } from '../sim/commands';
import type { GameState } from '../sim/types';
import { NewerSaveError, SaveError } from '../sim/save';
import { loadCareer, rawCareer, resetTestWorld, writeCareer, type Store } from '../storage/db';
import { twoLeagueCareer } from '../sim/fixtures';
import { ClubView } from './ClubView';
import { DressingRoom } from './DressingRoom';
import { PreviewPage } from './Preview';
import { ClubHistoryPage, WorldPage } from './World';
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
const moves = new Set<Command['type']>(['followUp', 'scout', 'recall', 'pass', 'reopen', 'signTrial']);

const HOME: Route[] = [{ name: 'home' }];
/** One browser history entry per screen, so the phone's back button and edge swipe go back inside the game. */
type Saving = { status: 'saved' | 'pending' | 'failed' | 'off'; why?: string };
interface Entry { career: string; stack: Route[]; scroll: number }
const entry = () => window.history.state as Entry | null;
/** Which career an entry belongs to: a fixture, a new game or an import never answers to another's screens. */
const keyOf = (s: GameState | null) => (s ? `${s.seed}:${s.fixtureMode ?? ''}` : '');
/** Time or a new career can remove what an old entry pointed at. */
const exists = (s: GameState, r: Route) => (r.name === 'player' ? !!s.people[r.id] : r.name === 'compare' ? !!s.people[r.id] && (!r.other || !!s.people[r.other])
  : r.name === 'club-view' || r.name === 'club-history' ? !!s.clubs[r.id] : r.name === 'award' ? s.awards.some((a) => a.id === r.id) : true);

export function App() {
  const [state, setState] = useState<GameState | null>(null);
  const [notice, setNotice] = useState('');
  const [blocked, setBlocked] = useState('');
  const [stack, setStack] = useState<Route[]>(HOME);
  const tabs = useRef<Record<string, string>>({});
  const [, redraw] = useState(0);
  const live = useRef<GameState | null>(null);
  /** Whether the latest change is on the device. An older write finishing says nothing about a newer one. */
  const [saving, setSaving] = useState<Saving>({ status: 'saved' });
  const writes = useRef(0);
  const lastSlow = useRef(0);
  const lastFollow = useRef(0);
  const leaving = useRef(false);
  const main = useRef<HTMLElement>(null);
  const restore = useRef(0);

  /** Show a career without writing it: opening or reloading must not rotate the backup. */
  const adopt = useCallback((next: GameState) => {
    live.current = next;
    setState(next);
  }, []);
  const persist = useCallback((next: GameState) => {
    // A test fixture never overwrites a real career: each session writes only its own kind of world.
    if (next.fixtureMode !== (TEST_WORLD ? 'two-league' : undefined)) { setSaving({ status: 'off' }); return; }
    const n = ++writes.current;
    setSaving({ status: 'pending' });
    writeCareer(next).then(() => { if (n === writes.current) setSaving({ status: 'saved' }); }, (e) => {
      if (n === writes.current) setSaving({
        status: 'failed', why: e instanceof NewerSaveError ? e.message
          : e instanceof SaveError ? `Not saved (${e.message}). Your last good save is kept; reload to return to it.`
            : 'Could not save on this device. Export your career from Club settings.',
      });
    });
  }, []);
  const commit = useCallback((next: GameState) => {
    adopt(next);
    persist(next);
  }, [adopt, persist]);

  useEffect(() => {
    loadCareer(STORE).then(({ state: saved, warning }) => {
      if (warning) setNotice(warning);
      if (saved) adopt(saved);
      else commit(freshWorld());
    }).catch((e: Error) => setBlocked(e.message));
  }, [adopt, commit]);

  useEffect(() => {
    // A reload opens Home. Earlier entries of the same career still work.
    window.history.scrollRestoration = 'manual';
    window.history.replaceState({ career: keyOf(live.current), stack: HOME, scroll: 0 } satisfies Entry, '');
    const pop = () => {
      leaving.current = false;
      const to = entry();
      const ok = !!to && to.career === keyOf(live.current) && !!live.current && to.stack.every((r) => exists(live.current!, r));
      if (!ok) window.history.replaceState({ career: keyOf(live.current), stack: HOME, scroll: 0 } satisfies Entry, '');
      restore.current = ok ? to.scroll : 0;
      setStack(ok ? to.stack : HOME);
    };
    // A page the browser kept in memory may hold an older career than the one now stored.
    const revived = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener('popstate', pop);
    window.addEventListener('pageshow', revived);
    return () => { window.removeEventListener('popstate', pop); window.removeEventListener('pageshow', revived); };
  }, []);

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
    // Second tap of a double tap on Play: a card or a match report row that has just appeared must not whisk the manager off.
    if ((r.name === 'player' || r.name === 'preview') && (route.name === 'home' || route.name === 'match') && Date.now() - lastSlow.current < 500) return;
    lastFollow.current = 0; // a tap on another screen is not a second tap
    const next = TABS.some(([t]) => t === r.name) ? [r] : [...stack, r];
    // Tapping the tab you are on returns to its top without adding a step to go back through.
    if (next.length > 1 || stack.length > 1 || stack[0].name !== r.name) {
      window.history.replaceState({ career: keyOf(live.current), stack, scroll: main.current?.scrollTop ?? 0 } satisfies Entry, '');
      window.history.pushState({ career: keyOf(live.current), stack: next, scroll: 0 } satisfies Entry, '');
    }
    setStack(next);
  };
  /** Another career's screens must not come back. */
  const restart = () => {
    tabs.current = {};
    window.history.replaceState({ career: keyOf(live.current), stack: HOME, scroll: 0 } satisfies Entry, '');
    setStack(HOME);
  };
  const back = () => {
    // The entry before a deeper screen is always the screen it was opened from.
    if (stack.length < 2 || leaving.current) return; // the second tap of a double tap
    leaving.current = true;
    window.history.back();
  };
  const act = (command: Command): GameState | null => {
    if (slow.has(command.type)) {
      if (Date.now() - lastSlow.current < 500) return null; // double tap
      lastSlow.current = Date.now();
    } else if (answers.has(command.type) && Date.now() - lastSlow.current < 500) return null; // second tap of a double tap
    // Sending, recalling or passing moves other buttons under the thumb: ignore an immediate second tap.
    // Two regional searches in a row are two different buttons, so those do not hold each other up.
    if (moves.has(command.type)) {
      if (Date.now() - lastFollow.current < 500) return null;
    }
    const out = dispatch(live.current!, command, state.rev);
    if (out.error) { setNotice(out.error); return null; }
    if (out.state === live.current) return null;
    if (moves.has(command.type) && command.type !== 'signTrial' && !(command.type === 'scout' && !command.personId)) lastFollow.current = Date.now();
    setNotice('');
    commit(out.state);
    // On a slow phone the work itself can outlast the guard, with the second tap still waiting behind it.
    if (slow.has(command.type)) lastSlow.current = Date.now();
    return out.state;
  };
  const tab = (key: string, initial: string): [string, (v: string) => void] =>
    [tabs.current[key] ?? initial, (v) => { tabs.current[key] = v; redraw((n) => n + 1); }];
  const newCareer = () => { commit(freshWorld()); restart(); };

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
      case 'preview': return <PreviewPage />;
      case 'world': return <WorldPage />;
      case 'club-history': return <ClubHistoryPage key={route.id} id={route.id} />;
      case 'dressing': return <DressingRoom />;
      case 'feed': return <Feed />;
      case 'award': return <AwardPage id={route.id} />;
      case 'settings': return <Settings />;
    }
  };

  const root = stack[0].name;
  return (
    <GameContext.Provider value={{ s: state, act, go, back, tab, newCareer, loadState: (s) => { commit(s); restart(); } }}>
      <div className="app">
        <main ref={main} className="screen" tabIndex={-1}>{page()}</main>
        {saving.status !== 'off' && <div className="save-state" data-save={saving.status} role="status">
          {saving.status === 'failed' ? <><span>{saving.why}</span><button onClick={() => persist(live.current!)}>Try again</button></>
            : <span>{saving.status === 'pending' ? 'Saving…' : 'Saved'}</span>}
        </div>}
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
