// Original procedural illustration. Appearance comes only from a stored seed: never from ability or nationality.
import { Rng } from '../sim/rng';
import type { Club, Person } from '../sim/types';

const SKIN = ['#f0c7a0', '#e0ac80', '#c98f63', '#a86f48', '#855233', '#5f3a26'];
const HAIR = ['#14100d', '#2c1d12', '#4a2f1b', '#7a4f28', '#b98a4a', '#8d3b1f'];

export function Portrait({ person, size = 36, years, club, label }: { person: Person; size?: number; years: number; club?: Club | null; label?: string }) {
  const r = new Rng(person.appearance, 'face');
  const skin = r.pick(SKIN), hair = r.pick(HAIR);
  const style = r.int(0, 4), brow = r.uniform(-1.5, 1.5), jaw = r.uniform(-5, 5), eye = r.uniform(-1.5, 1.5);
  const beard = r.chance(0.35);
  const grey = Math.max(0, Math.min(0.85, (years - 31) / 14));
  const [kit, trim] = club?.colors ?? ['#4a4d55', '#8a8e98'];
  const face = `M31 40 C31 20 69 20 69 40 C69 ${56 + jaw} ${62 + jaw} 73 50 73 C${38 - jaw} 73 31 ${56 + jaw} 31 40Z`;
  const hairPaths = [
    'M29 42 C24 14 76 12 71 42 C66 28 60 30 50 28 C40 30 34 28 29 42Z',
    'M30 38 C30 16 70 16 70 38 C62 24 38 24 30 38Z',
    'M27 46 C18 8 82 8 73 46 C70 34 70 30 62 28 C54 36 40 24 34 30 C30 34 30 38 27 46Z',
    'M32 34 C36 18 64 18 68 34 C58 27 42 27 32 34Z',
    'M28 56 C18 10 82 10 72 56 C70 40 68 30 60 27 C48 34 38 30 34 34 C30 40 31 48 28 56Z',
  ];
  return (
    <svg className="portrait" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={label ?? `${person.first} ${person.last}`}>
      <rect width="100" height="100" rx="12" fill="#2b2d33" />
      <path d="M0 30 L60 0 H85 L0 62Z" fill="#383a42" opacity=".6" />
      <path d="M12 100 C16 78 34 74 50 74 C66 74 84 78 88 100Z" fill={kit} />
      <path d="M40 75 L50 86 L60 75" fill="none" stroke={trim} strokeWidth="4" />
      <path d="M42 62 H58 V76 L50 83 L42 76Z" fill={skin} />
      <path d={face} fill={skin} />
      <path d="M50 25 C66 25 69 33 69 40 C69 58 62 72 50 73 C60 62 60 40 50 25Z" fill="#000" opacity=".16" />
      {beard && years >= 21 && <path d="M36 57 C40 76 60 76 64 57 C58 66 42 66 36 57Z" fill={hair} opacity=".75" />}
      <path d={hairPaths[style]} fill={hair} />
      <path d={hairPaths[style]} fill="#d8d8d8" opacity={grey} />
      <path d={`M37 ${42 + brow} L46 ${42 - brow / 2}M54 ${42 - brow / 2} L63 ${42 + brow}`} stroke={hair} strokeWidth="2.4" strokeLinecap="round" />
      <ellipse cx={41.5 - eye / 2} cy="47" rx="2.6" ry="1.9" fill="#1b1512" />
      <ellipse cx={58.5 + eye / 2} cy="47" rx="2.6" ry="1.9" fill="#1b1512" />
      <path d="M50 46 L47.5 57 L52 57.5" fill="none" stroke="#000" strokeOpacity=".3" strokeWidth="1.8" />
      <path d="M43 64 Q50 67 57 63.5" fill="none" stroke="#5a2a22" strokeWidth="2.2" strokeLinecap="round" />
      {years >= 32 && <path d="M36 52 l5 3M64 52 l-5 3" stroke="#000" strokeOpacity=".25" strokeWidth="1.2" />}
    </svg>
  );
}

export function Crest({ club, size = 28 }: { club: Club; size?: number }) {
  const [a, b] = club.colors;
  const motifs = [
    <path d="M14 38 H50 M16 38 V30 Q22 22 28 30 V38 M36 38 V30 Q42 22 48 30 V38" fill="none" />,
    <path d="M22 42 V24 H27 V29 H30 V24 H35 V29 H38 V24 H43 V42 Z" fill={b} />,
    <path d="M32 18 L37 30 L48 31 L39 38 L43 49 L32 42 L21 49 L25 38 L16 31 L27 30 Z" fill={b} />,
    <path d="M16 30 Q24 22 32 30 T48 30 M16 40 Q24 32 32 40 T48 40" fill="none" />,
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`${club.name} crest`}>
      {club.crest === 'shield'
        ? <path d="M6 6 H58 V32 C58 48 46 56 32 62 C18 56 6 48 6 32 Z" fill={a} stroke="#F6F6F7" strokeWidth="3" />
        : <circle cx="32" cy="32" r="29" fill={a} stroke="#F6F6F7" strokeWidth="3" />}
      <g stroke={b} strokeWidth="4" strokeLinecap="round">{motifs[club.motif]}</g>
    </svg>
  );
}

/** Painted-style ground at dusk; club colours appear only on flags and stands. */
export function Stadium({ club, training = false }: { club: Club; training?: boolean }) {
  const [a, b] = club.colors;
  const rng = new Rng(club.motif + club.capacity, 'ground');
  return (
    <svg className="painting" viewBox="0 0 390 120" preserveAspectRatio="xMidYMid slice" role="img" aria-label={training ? 'Illustration of the training ground at dusk' : `Illustration of ${club.short}'s ground at dusk`}>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b3552" /><stop offset=".6" stopColor="#c56b45" /><stop offset="1" stopColor="#f0b36a" /></linearGradient>
      </defs>
      <rect width="390" height="120" fill="url(#sky)" />
      <circle cx="262" cy="46" r="13" fill="#ffd89a" />
      {[...Array(14)].map((_, i) => <path key={i} d={`M${rng.int(0, 360)} ${rng.int(6, 36)} q ${rng.int(14, 34)} -${rng.int(2, 7)} ${rng.int(40, 80)} 0`} stroke="#f7c490" strokeOpacity=".35" strokeWidth={rng.int(2, 5)} fill="none" strokeLinecap="round" />)}
      <path d="M0 68 Q70 34 140 62 T300 52 T390 60 V80 H0Z" fill="#3f4a47" />
      <path d="M0 74 Q100 58 200 72 T390 68 V84 H0Z" fill="#2c3632" />
      {!training && <><path d="M0 62 L92 72 V92 H0Z" fill="#232428" /><path d="M298 74 L390 60 V92 H298Z" fill="#232428" />
        {[...Array(130)].map((_, i) => { const left = i % 2 === 0; return <circle key={i} cx={left ? rng.int(2, 90) : rng.int(300, 388)} cy={rng.int(75, 89)} r="1.6" fill={rng.pick([a, b, '#e8c9a0', '#8a8e98'])} />; })}
        {[36, 350].map((x) => <g key={x}><path d={`M${x} 70 V26`} stroke="#15161a" strokeWidth="3" /><rect x={x - 11} y="18" width="22" height="10" fill="#15161a" />{[0, 1, 2].map((i) => <circle key={i} cx={x - 6 + i * 6} cy="23" r="2.4" fill="#fff3cf" />)}</g>)}</>}
      <path d="M0 90 H390 V120 H0Z" fill="#33563a" />
      {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M${i * 90 - 20} 120 L${120 + i * 36} 90 h18 L${i * 90 + 24} 120Z`} fill="#3d6844" />)}
      <path d="M40 98 H350 M195 90 V120" stroke="#e9ead9" strokeOpacity=".5" strokeWidth="1.2" />
      {(training ? [70, 110, 150, 235, 280, 320] : [120, 160, 232, 270]).map((x, i) => <g key={x}><circle cx={x} cy={96 + (i % 3) * 5} r="2.6" fill="#d9a67c" /><path d={`M${x} ${98 + (i % 3) * 5} v7 m-3 5 l3 -5 l3 5`} stroke={i % 2 ? a : '#141416'} strokeWidth="3" fill="none" /></g>)}
      {!training && [18, 66, 318, 368].map((x, i) => <g key={x}><path d={`M${x} 120 V${88 + (i % 2) * 8}`} stroke="#111" strokeWidth="2.5" /><path d={`M${x} ${88 + (i % 2) * 8} q 16 -7 30 2 l -3 14 q -14 -7 -27 0z`} fill={i % 2 ? b : a} /></g>)}
    </svg>
  );
}

const ICONS: Record<string, string> = {
  home: 'M4 11 L12 4 L20 11 V20 H14 V14 H10 V20 H4 Z',
  squad: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20c0-4 3-6 6-6s6 2 6 6M16 11a2.5 2.5 0 1 0 0-5M17 14c3 .4 4.5 2.6 4.5 5',
  scout: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 L21 21',
  academy: 'M2 9 L12 5 L22 9 L12 13 Z M6 11 V16 C9 19 15 19 18 16 V11 M22 9 V15',
  club: 'M5 4 H19 V12 C19 17 15 19 12 21 C9 19 5 17 5 12 Z',
  back: 'M15 5 L8 12 L15 19',
};
export const Icon = ({ name }: { name: string }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={ICONS[name]} /></svg>
);
