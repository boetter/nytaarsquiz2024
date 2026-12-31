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
  {
    id: 'marvel', group: 'kids',
    name: 'Marvel', emoji: '🍿', color: 'red', hex: '#FF4F6D',
    tagline: 'Hvem er hvem bag masken?',
  },
  {
    id: 'demon', group: 'kids',
    name: 'Demon Slayer', emoji: '🌊', color: 'cyan', hex: '#39C6FF',
    tagline: 'Træk vejret dybt, og følg Tanjiro',
  },
  {
    id: 'hero', group: 'kids',
    name: 'My Hero Academia', emoji: '⚡', color: 'yellow', hex: '#FFD23F',
    tagline: 'Første skoledag for superhelte',
  },
  {
    id: 'fortnite', group: 'kids',
    name: 'Fortnite', emoji: '🎮', color: 'violet', hex: '#B872FF',
    tagline: 'Hvor lander vi, og hvem huskede at takke chaufføren?',
  },
  {
    id: 'roskilde', group: 'parents',
    name: 'Roskilde Festival', emoji: '⛺', color: 'orange', hex: '#FF8A3D',
    tagline: 'Pak teltet, og find vej til Orange Scene',
  },
  {
    id: 'popkryds', group: 'parents',
    name: 'Popkryds', emoji: '🎤', color: 'pink', hex: '#FF6FCF',
    tagline: 'Gæt et hit, og få det på hjernen',
  },
  {
    id: 'album', group: 'parents',
    name: 'Årets bedste musikalbum', emoji: '💿', color: 'green', hex: '#2EDFA3',
    tagline: 'Fra pladespilleren til Grammy-scenen',
  },
  {
    id: 'midtvalg', group: 'parents',
    name: 'Midtvejsvalg', emoji: '🗳️', color: 'blue', hex: '#6C7BFF',
    tagline: 'USA går til valg mellem to præsidentvalg',
  },
  {
    id: 'hjemme', group: 'family',
    name: 'Derhjemme', emoji: '🏠', color: 'orange', hex: '#FF8A3D',
    tagline: 'Det, der sker i køkkenet, bliver til quizspørgsmål',
  },
  {
    id: 'derude', group: 'family',
    name: 'Derude', emoji: '🧭', color: 'cyan', hex: '#39C6FF',
    tagline: 'Når vi bliver lukket ud',
  },
  {
    id: 'sommerhus', group: 'family',
    name: 'I sommerhus', emoji: '🌲', color: 'green', hex: '#2EDFA3',
    tagline: 'Sne, insekter og heste uden bordskik',
  },
  {
    id: 'begivenhed', group: 'family',
    name: 'Store begivenheder', emoji: '🎉', color: 'pink', hex: '#FF6FCF',
    tagline: 'Dagene, vi husker fra 2026',
  },
];

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

// På forsiden og i spilvælgeren står vores egne emner først.
export const CATEGORY_GROUPS = [
  { id: 'family', name: 'Kun os' },
  { id: 'kids', name: 'For børn' },
  { id: 'parents', name: 'For forældre' },
  { id: 'year', name: 'Året der gik' },
].map((g) => ({ ...g, cats: CATEGORIES.filter((c) => (c.group || 'year') === g.id).map((c) => c.id) }));
