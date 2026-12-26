// Replaceable starting data. Everything here is invented; the simulation never depends on a specific entry.
import type { Club } from './types';

type ClubSeed = Pick<Club, 'id' | 'name' | 'short' | 'colors' | 'crest' | 'motif' | 'policy' | 'strength' | 'capacity'>;

export const CLUB_SEEDS: ClubSeed[] = [
  { id: 'westbridge', name: 'Westbridge FC', short: 'Westbridge', colors: ['#FF812F', '#141416'], crest: 'shield', motif: 0, policy: 'academy', strength: 64, capacity: 14000 },
  { id: 'kingsport', name: 'Kingsport Athletic', short: 'Kingsport', colors: ['#8E2F3C', '#F1E9DA'], crest: 'shield', motif: 1, policy: 'challenger', strength: 70, capacity: 18000 },
  { id: 'ashford', name: 'Ashford Town', short: 'Ashford', colors: ['#D9A441', '#1E2A44'], crest: 'shield', motif: 2, policy: 'trader', strength: 68, capacity: 16000 },
  { id: 'harrowmere', name: 'Harrowmere United', short: 'Harrowmere', colors: ['#2F6F8F', '#F4F4F4'], crest: 'round', motif: 1, policy: 'veteran', strength: 66, capacity: 15000 },
  { id: 'oakfield', name: 'Oakfield Rovers', short: 'Oakfield', colors: ['#3E7C4F', '#F2E8C9'], crest: 'round', motif: 3, policy: 'academy', strength: 65, capacity: 12000 },
  { id: 'marlow', name: 'Marlow Vale', short: 'Marlow', colors: ['#6B4E9B', '#EFEFEF'], crest: 'shield', motif: 3, policy: 'trader', strength: 63, capacity: 11000 },
  { id: 'coldharbour', name: 'Coldharbour City', short: 'Coldharbour', colors: ['#C8372D', '#111111'], crest: 'round', motif: 0, policy: 'challenger', strength: 62, capacity: 13000 },
  { id: 'stonewell', name: 'Stonewell FC', short: 'Stonewell', colors: ['#7A8793', '#12233A'], crest: 'round', motif: 2, policy: 'veteran', strength: 60, capacity: 10000 },
];

export const REGIONS = ['Home counties', 'Iberia', 'West Africa', 'East Asia', 'South America', 'Nordics'] as const;

export const NAMES: Record<string, { region: string; first: string[]; last: string[] }> = {
  England: { region: 'Home counties', first: ['Jack', 'Owen', 'Callum', 'Reece', 'Harvey', 'Ellis', 'Jude', 'Mason', 'Theo', 'Archie', 'Louis', 'Kieran'], last: ['Marsh', 'Brooks', 'Wells', 'Reed', 'Dyer', 'Bell', 'Jones', 'Hartley', 'Pryce', 'Cole', 'Whitlock', 'Ashby', 'Fenwick', 'Holloway', 'Stanning'] },
  Ireland: { region: 'Home counties', first: ['Cian', 'Oisín', 'Darragh', 'Conor', 'Fionn', 'Seán'], last: ['Byrne', 'Ó Súilleabháin', 'Doyle', 'Keane', 'Mac Giolla Phádraig', 'Nolan'] },
  Portugal: { region: 'Iberia', first: ['Rafael', 'Tiago', 'Duarte', 'João', 'Gonçalo', 'Afonso'], last: ['Silva', 'Costa', 'Duarte', 'Ferreira', 'Lima', 'Sequeira', 'Magalhães'] },
  Spain: { region: 'Iberia', first: ['Iker', 'Álvaro', 'Unai', 'Pablo', 'Martín', 'Héctor'], last: ['Ibáñez', 'Ortega', 'Quintana', 'Serrano', 'Vidal', 'Etxeberria'] },
  Nigeria: { region: 'West Africa', first: ['Chidi', 'Emeka', 'Tunde', 'Femi', 'Ifeanyi', 'Sola'], last: ['Okoro', 'Adeyemi', 'Balogun', 'Eze', 'Nwosu', 'Olatunji'] },
  Ghana: { region: 'West Africa', first: ['Kwame', 'Kofi', 'Yaw', 'Ebo', 'Kojo'], last: ['Mensah', 'Boateng', 'Owusu', 'Appiah', 'Asante'] },
  Japan: { region: 'East Asia', first: ['Ren', 'Haruto', 'Kaito', 'Sora', 'Yuma'], last: ['Ito', 'Sato', 'Nakamura', 'Kobayashi', 'Fujimoto'] },
  Korea: { region: 'East Asia', first: ['Min-jun', 'Seo-jin', 'Ji-ho', 'Do-yun', 'Ha-joon', 'Si-woo'], last: ['Park', 'Kang', 'Yoon', 'Seong', 'Baek', 'Hwang'] },
  Brazil: { region: 'South America', first: ['Caio', 'Matheus', 'Davi', 'Luan', 'Vinícius'], last: ['Araújo', 'Barbosa', 'Nogueira', 'Teixeira', 'Conceição'] },
  Argentina: { region: 'South America', first: ['Thiago', 'Lautaro', 'Bautista', 'Joaquín', 'Ramiro', 'Facundo'], last: ['Acosta', 'Benítez', 'Ledesma', 'Peralta', 'Sosa', 'Cabrera', 'Villalba'] },
  Norway: { region: 'Nordics', first: ['Eirik', 'Sindre', 'Magnus', 'Håkon', 'Vegard', 'Ola'], last: ['Bjørnstad', 'Haugen', 'Lunde', 'Østby', 'Fosse', 'Tveit'] },
  Sweden: { region: 'Nordics', first: ['Elias', 'Linus', 'Anton', 'Viggo', 'Melker', 'Albin'], last: ['Lindqvist', 'Åberg', 'Sjöberg', 'Nyström', 'Holmgren', 'Ekdahl'] },
};
export const NAT_WEIGHT: Record<string, number> = { England: 42, Ireland: 8, Portugal: 7, Spain: 6, Nigeria: 8, Ghana: 6, Japan: 5, Korea: 3, Brazil: 6, Argentina: 4, Norway: 3, Sweden: 3 };

export const SCOUTS = [
  { id: 'scout-a', name: 'Nell Garside', judgment: 0.75 },
  { id: 'scout-b', name: 'Bram Okafor', judgment: 0.5 },
];
