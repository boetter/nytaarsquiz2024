// Quizzens kategorier. `color` er navnet på en konfetti-token i css/tokens.css (--c-<color>).
// `hex` er samme farve til canvas/fyrværkeri. Rækkefølgen her er standardrækkefølgen i menuer.

export const CATEGORIES = [
  {
    id: 'politik',
    name: 'Christiansborg',
    emoji: '🏛️',
    color: 'red',
    hex: '#FF4F6D',
    tagline: 'Valg, vælgerlussinger og magtens korridorer',
  },
  {
    id: 'sport',
    name: 'Sportsåret',
    emoji: '🏆',
    color: 'green',
    hex: '#2EDFA3',
    tagline: 'Guld, gråd og gule kort',
  },
  {
    id: 'kultur',
    name: 'Skærm & scene',
    emoji: '🎬',
    color: 'violet',
    hex: '#B872FF',
    tagline: 'Film, tv, musik og alt det, vi så i stedet for at sove',
  },
  {
    id: 'royal',
    name: 'Kongehus & kendte',
    emoji: '👑',
    color: 'yellow',
    hex: '#FFD23F',
    tagline: 'Kroner, kjoler og kendisser',
  },
  {
    id: 'penge',
    name: 'Penge & priser',
    emoji: '💸',
    color: 'orange',
    hex: '#FF8A3D',
    tagline: 'Hvad kostede det – og hvem tjente på det?',
  },
  {
    id: 'verden',
    name: 'Verden derude',
    emoji: '🌍',
    color: 'blue',
    hex: '#6C7BFF',
    tagline: 'Grønland, stormagter og resten af kloden set fra Danmark',
  },
  {
    id: 'natur',
    name: 'Vejr & videnskab',
    emoji: '🌦️',
    color: 'cyan',
    hex: '#39C6FF',
    tagline: 'Storme, stjerner og ting i reagensglas',
  },
  {
    id: 'skaevt',
    name: 'Danmark rundt',
    emoji: '🦭',
    color: 'pink',
    hex: '#FF6FCF',
    tagline: 'Lokale perler og årets skæveste historier',
  },
];

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
