import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createCareer, dispatch, type Command } from '../sim/commands';
import type { GameState } from '../sim/types';
import { NewerSaveError, SaveError } from '../sim/save';
import { loadCareer, OtherTabError, rawCareer, resetTestWorld, writeCareer, type Store } from '../storage/db';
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
interface Entry { career: string; stack: Route[]; scroll: number; /** Steps from where this visit began. */ at?: number }
const entry = () => window.history.state as Entry | null;
/** Safari refuses more than 100 history calls in half a minute. The game carries on; only that step of Back is lost. */
const note = (how: 'pushState' | 'replaceState', e: Entry) => { try { window.history[how](e, ''); } catch { /* see above */ } };
const same = (a: Route[], b: Route[]) => JSON.stringify(a) === JSON.stringify(b);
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
  /** Changes with every new career or import, so even an older copy of the same career does not answer to these screens. */
  const visit = useRef(Number(entry()?.career?.split(':')[2]) || 1);
  /** Which career an entry belongs to. */
  const keyOf = useCallback(() => (live.current ? `${live.current.seed}:${live.current.fixtureMode ?? ''}:${visit.current}` : ''), []);
  /** A timer while the Back arrow waits for the browser to step back. */
  const leaving = useRef(0);
  const lastBack = useRef(0);
  /** The screen the Back arrow promised, which a reload may have wiped from its entry. */
  const parent = useRef<Route[] | null>(null);
  /** Set while stepping back over the entries of a career that is no longer open. */
  const clearing = useRef(0);
  const lastAnswer = useRef(0);
  const main = useRef<HTMLElement>(null);
  const restore = useRef(0);
  const popped = useRef(() => {});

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
        status: 'failed', why: e instanceof NewerSaveError || e instanceof OtherTabError ? e.message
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
    loadCareer(STORE).then(({ state: saved, warning, unsaved }) => {
      // A change that could not be finished is shown as not saved, with the way to try again.
      if (unsaved) setSaving({ status: 'failed', why: warning! });
      else if (warning) setNotice(warning);
      if (saved) adopt(saved);
      else commit(freshWorld());
    }).catch((e: Error) => setBlocked(e.message));
  }, [adopt, commit]);

  /** Home, in place of whatever entry this is. */
  const home = useCallback(() => {
    note('replaceState', { career: keyOf(), stack: HOME, scroll: 0, at: entry()?.at ?? 0 });
    setStack(HOME);
  }, [keyOf]);
  /** Step back over another career's entries in one go, so that Back from the new Home does not wade through them. */
  const clear = useCallback(() => {
    const steps = Math.min(entry()?.at ?? 0, window.history.length - 1);
    if (steps < 1 || clearing.current) return;
    // A browser keeps only so many entries and ignores a jump past the oldest: give up quietly then.
    clearing.current = window.setTimeout(() => { clearing.current = 0; }, 400);
    window.history.go(-steps);
  }, []);

  useEffect(() => {
    // A reload opens Home. Earlier entries of the same career still work.
    window.history.scrollRestoration = 'manual';
    note('replaceState', { career: keyOf(), stack: HOME, scroll: 0, at: entry()?.at ?? 0 });
    const pop = () => {
      // Pressed before the career was read: the entry is left as it is and answered once the career is open.
      if (!live.current) return;
      window.clearTimeout(leaving.current);
      leaving.current = 0;
      const promised = parent.current;
      parent.current = null;
      if (clearing.current) { window.clearTimeout(clearing.current); clearing.current = 0; home(); return; }
      const to = entry();
      const s = live.current;
      if (!to || to.career !== keyOf()) { home(); clear(); return; }
      const wanted = promised && !same(promised, to.stack) ? { ...to, stack: promised, scroll: 0 } : to;
      // Something on the way there may be gone: stop at the last screen that still exists.
      const gone = wanted.stack.findIndex((r) => !exists(s, r));
      const next = gone < 0 ? wanted : { ...wanted, stack: gone ? wanted.stack.slice(0, gone) : HOME, scroll: 0 };
      if (next !== to) note('replaceState', next);
      restore.current = next.scroll;
      setStack(next.stack);
    };
    popped.current = pop;
    // A page the browser kept in memory may hold an older career than the one now stored.
    const revived = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener('popstate', pop);
    window.addEventListener('pageshow', revived);
    return () => { window.removeEventListener('popstate', pop); window.removeEventListener('pageshow', revived); };
  }, [home, clear, keyOf]);

  const opened = state !== null;
  useEffect(() => {
    if (!opened) return;
    // The reload wrote its Home entry before the career was read, so it is claimed for that career now.
    if (entry()?.career === '') note('replaceState', { ...entry()!, career: keyOf() });
    else popped.current();
  }, [opened, keyOf]);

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

  const justNow = (when: { current: number }) => Date.now() - when.current < 500;
  const go = (r: Route) => {
    // Second tap of a double tap on Play or on an answer: a card or a match report row that has just moved under the thumb must not whisk the manager off.
    if ((r.name === 'player' || r.name === 'preview') && (route.name === 'home' || route.name === 'match') && (justNow(lastSlow) || justNow(lastAnswer))) return;
    if (clearing.current || leaving.current) return;
    lastFollow.current = 0; // a tap on another screen is not a second tap
    const next = TABS.some(([t]) => t === r.name) ? [r] : [...stack, r];
    // Tapping the tab you are on returns to its top without adding a step to go back through.
    if (next.length > 1 || stack.length > 1 || stack[0].name !== r.name) {
      const at = entry()?.at ?? 0;
      note('replaceState', { career: keyOf(), stack, scroll: main.current?.scrollTop ?? 0, at });
      note('pushState', { career: keyOf(), stack: next, scroll: 0, at: at + 1 });
    }
    setStack(next);
  };
  /** Another career's screens must not come back. */
  const restart = () => {
    tabs.current = {};
    visit.current += 1;
    home();
    clear();
  };
  const back = () => {
    // The second tap of a double tap, which may land on the arrow of the screen before.
    if (stack.length < 2 || leaving.current || Date.now() - lastBack.current < 350) return;
    lastBack.current = Date.now();
    lastFollow.current = 0; // a tap on another screen is not a second tap
    const to = stack.slice(0, -1);
    // The browser refused to record this screen, so there is no step of its own to take back.
    if (!same(entry()?.stack ?? [], stack)) { setStack(to); return; }
    // The oldest entry a browser keeps has nothing before it, and then no answer comes.
    leaving.current = window.setTimeout(() => {
      leaving.current = 0;
      parent.current = null;
      note('replaceState', { career: keyOf(), stack: to, scroll: 0, at: entry()?.at ?? 0 });
      setStack(to);
    }, 400);
    parent.current = to;
    window.history.back();
  };
  const act = (command: Command): GameState | null => {
    if (slow.has(command.type)) {
      // A double tap on Play, or on the answer that has just let Play slide under the thumb.
      if (justNow(lastSlow) || justNow(lastAnswer)) return null;
      lastSlow.current = Date.now();
      // Answering closes a card and moves the next one up, so a second tap would answer that one too.
    } else if (answers.has(command.type) && (justNow(lastSlow) || justNow(lastAnswer))) return null;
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
    if (answers.has(command.type)) lastAnswer.current = Date.now();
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
