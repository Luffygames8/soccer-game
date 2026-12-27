// The second league of the two-league test world. Every club and name here is invented.
import type { CLUB_SEEDS } from './data';

export const IBERIA = { id: 'iberia', name: 'Liga Ibérica', region: 'Iberia' } as const;

export type IberianNat = 'Spain' | 'Portugal';

export const IBERIA_CLUBS: ((typeof CLUB_SEEDS)[number] & { nat: IberianNat })[] = [
  { id: 'brisamar', nat: 'Spain', name: 'Atlético Brisamar', short: 'Brisamar', colors: ['#1F5FA8', '#F4F4F4'], crest: 'shield', motif: 0, policy: 'challenger', strength: 70, capacity: 18000 },
  { id: 'altorrey', nat: 'Spain', name: 'CF Altorrey', short: 'Altorrey', colors: ['#B3202A', '#F2C14E'], crest: 'round', motif: 1, policy: 'trader', strength: 68, capacity: 16000 },
  { id: 'ribaluz', nat: 'Portugal', name: 'Sporting Ribaluz', short: 'Ribaluz', colors: ['#14634A', '#F4F4F4'], crest: 'shield', motif: 2, policy: 'academy', strength: 66, capacity: 15000 },
  { id: 'castrovento', nat: 'Spain', name: 'UD Castrovento', short: 'Castrovento', colors: ['#E4E0D4', '#3B2F63'], crest: 'round', motif: 3, policy: 'veteran', strength: 65, capacity: 14000 },
  { id: 'vilamarente', nat: 'Portugal', name: 'Vila Marente FC', short: 'Marente', colors: ['#0E7C86', '#10202B'], crest: 'round', motif: 0, policy: 'trader', strength: 64, capacity: 13000 },
  { id: 'sierralba', nat: 'Spain', name: 'Deportivo Sierralba', short: 'Sierralba', colors: ['#F4F4F4', '#8A1C4A'], crest: 'shield', motif: 3, policy: 'academy', strength: 63, capacity: 12000 },
  { id: 'calvessa', nat: 'Portugal', name: 'Clube da Calvessa', short: 'Calvessa', colors: ['#F28C28', '#1B1B3A'], crest: 'shield', motif: 1, policy: 'challenger', strength: 62, capacity: 11000 },
  { id: 'lunavega', nat: 'Spain', name: 'Racing Lunavega', short: 'Lunavega', colors: ['#2B2B2B', '#9AD1D4'], crest: 'round', motif: 2, policy: 'veteran', strength: 60, capacity: 10000 },
];

const words = (text: string): string[] => text.split(' ');

/** Kept apart from the shared name lists, which must not change. Large enough for many seasons of intakes. */
export const IBERIAN_NAMES: Record<IberianNat, { first: string[]; last: string[] }> = {
  Spain: {
    first: words('Adrián Aitor Alejandro Alonso Andrés Ángel Antonio Arnau Asier Biel Borja Bruno Carlos César Cristian Daniel Darío David Diego Eduardo Eloy Enrique Eric Fabián Fermín Gabriel Gael Gerard Gonzalo Guillermo Hugo Ignacio Ismael Iván Izan Jaime Javier Jesús Joel Jon Jordi Jorge José Julen Julián Leo Lucas Luis Manuel Marc Marcos Mario Mateo Miguel Nacho Nicolás Óscar Pau Pedro Pol Rafa Raúl Ricardo Roberto Rodrigo Rubén Samuel Santiago Saúl Sergio Tomás Víctor Yeray'),
    last: words('Aguilar Alarcón Almansa Aranda Arjona Arroyo Ayala Barrios Becerra Beltrán Bermejo Blanco Bravo Cabello Calvo Camacho Campos Carmona Carrasco Castaño Cebrián Cifuentes Collado Cordero Correa Crespo Cuesta Delgado Domínguez Durán Escobar Espinosa Esteban Figueroa Gallego Garrido Gil Guerrero Hidalgo Huerta Iglesias Izquierdo Lara Lozano Luque Macías Maldonado Manzano Marín Medina Merino Molina Montero Mora Moreno Navarro Nieto Ocaña Olmedo Pacheco Palacios Pardo Pastor Peña Perales Prieto Quesada Redondo Reyes Robles Roldán Rosales Salas Salcedo Santana Segura Soler Soto Tejero Toledo Trujillo Valle Vargas Vega Velasco Zamora Zúñiga'),
  },
  Portugal: {
    first: words('Abel Adriano Alexandre André António Artur Bento Bernardo Bruno Caetano Carlos César Cláudio Cristiano Daniel David Dinis Diogo Edgar Eduardo Emanuel Fábio Fernando Filipe Francisco Frederico Gabriel Gaspar Gil Guilherme Gustavo Henrique Hugo Isaac Ivo Jaime Joaquim Jorge José Júlio Leandro Leonardo Lourenço Lucas Luís Manuel Marco Mário Martim Mateus Mauro Miguel Nelson Nuno Paulo Pedro Renato Ricardo Roberto Rodrigo Rúben Rui Salvador Samuel Santiago Sérgio Simão Telmo Tomás Valter Vasco Vicente Vítor Xavier'),
    last: words('Abreu Aguiar Almeida Alves Amaral Amorim Andrade Antunes Araújo Azevedo Baptista Barros Bastos Borges Braga Branco Brito Cabral Caldeira Campos Cardoso Carneiro Carvalho Castro Cerqueira Coelho Correia Couto Cruz Cunha Dias Domingues Esteves Faria Fernandes Figueiredo Fonseca Freitas Gaspar Gomes Gouveia Guerreiro Henriques Leal Leite Lopes Loureiro Macedo Machado Maia Marques Martins Matias Matos Meireles Melo Mendes Miranda Monteiro Morais Moreira Mota Moura Neves Nogueira Nunes Oliveira Pacheco Paiva Pereira Pinheiro Pinho Pinto Pires Ramos Rebelo Reis Ribeiro Rocha Rodrigues Sampaio Santos Saraiva Seixas Simões Soares Tavares Teixeira Valente Vaz Ventura Vieira'),
  },
};
