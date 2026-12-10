// EKSEMPELSPØRGSMÅL til udvikling og test (tidløs paratviden, ikke 2026-stof).
// Bruges af dev-harnessen (dev.html) og af testene, så alle svarformer kan afprøves
// uafhængigt af den rigtige spørgsmålsbank i data/questions.js.

export const SAMPLES = [
  // --- politik -------------------------------------------------------------
  {
    id: 'x-politik-01', cat: 'politik', type: 'mc', diff: 1, final: true,
    q: 'Hvor mange medlemmer har Folketinget?',
    options: ['179', '175', '169', '150'], answer: 0,
    fact: '175 vælges i Danmark, to i Grønland og to på Færøerne.',
    src: 'https://da.wikipedia.org/wiki/Folketinget',
  },
  {
    id: 'x-politik-02', cat: 'politik', type: 'slider', diff: 2,
    q: 'Hvor mange procent af stemmerne skal et parti have for at klare spærregrænsen?',
    min: 0, max: 10, step: 0.5, answer: 2, tol: 3, unit: '%',
    fact: 'Spærregrænsen på 2 procent er blandt de laveste i Europa.',
    src: 'https://da.wikipedia.org/wiki/Sp%C3%A6rregr%C3%A6nse',
  },
  {
    id: 'x-politik-03', cat: 'politik', type: 'order', diff: 2,
    q: 'Sæt statsministrene i den rækkefølge, de første gang fik posten',
    top: 'Først', bottom: 'Senest',
    items: [
      { t: 'Poul Schlüter', note: '1982' },
      { t: 'Poul Nyrup Rasmussen', note: '1993' },
      { t: 'Anders Fogh Rasmussen', note: '2001' },
      { t: 'Helle Thorning-Schmidt', note: '2011' },
      { t: 'Mette Frederiksen', note: '2019' },
    ],
    fact: 'Fem statsministre fra fire forskellige partier på 37 år.',
    src: 'https://da.wikipedia.org/wiki/Danmarks_statsministre',
  },
  {
    id: 'x-politik-04', cat: 'politik', type: 'pairs', diff: 1,
    q: 'Par politikerne med deres parti',
    leftTitle: 'Politiker', rightTitle: 'Parti',
    left: ['Mette Frederiksen', 'Lars Løkke Rasmussen', 'Pia Olsen Dyhr', 'Troels Lund Poulsen'],
    right: ['Socialdemokratiet', 'Moderaterne', 'SF', 'Venstre'],
    fact: 'Lars Løkke stiftede Moderaterne i 2021 efter mange år som formand for Venstre.',
    src: 'https://da.wikipedia.org/wiki/Moderaterne_(Danmark)',
  },

  // --- sport ----------------------------------------------------------------
  {
    id: 'x-sport-01', cat: 'sport', type: 'map', diff: 2,
    q: 'Hvor ligger Jyske Bank Boxen, hvor håndboldlandsholdet ofte spiller?',
    lat: 56.117, lon: 8.952, place: 'Herning',
    fact: 'Boxen i Herning har plads til omkring 15.000 tilskuere.',
    src: 'https://da.wikipedia.org/wiki/Jyske_Bank_Boxen',
  },
  {
    id: 'x-sport-02', cat: 'sport', type: 'wheel', diff: 1,
    q: 'I hvilken måned køres størstedelen af Tour de France?',
    answer: 7,
    fact: 'Løbet slutter traditionelt på Champs-Élysées i Paris sidst i juli.',
    src: 'https://da.wikipedia.org/wiki/Tour_de_France',
  },
  {
    id: 'x-sport-03', cat: 'sport', type: 'letters', diff: 2,
    q: 'Hvad hedder Danmarks Tour de France-vinder fra 2022 og 2023 til efternavn?',
    answer: 'VINGEGAARD', hint: 'Efternavn',
    fact: 'Jonas Vingegaard arbejdede engang på fiskeauktionen i Hanstholm.',
    src: 'https://da.wikipedia.org/wiki/Jonas_Vingegaard',
  },
  {
    id: 'x-sport-04', cat: 'sport', type: 'pop', diff: 1,
    q: 'Hvilken farve har førertrøjen i Tour de France?',
    options: ['Gul', 'Grøn', 'Prikket', 'Hvid'], answer: 0,
    fact: 'Den gule trøje blev indført i 1919 – farven matchede arrangøravisens gule papir.',
    src: 'https://da.wikipedia.org/wiki/Den_gule_f%C3%B8rertr%C3%B8je',
  },

  // --- kultur ---------------------------------------------------------------
  {
    id: 'x-kultur-01', cat: 'kultur', type: 'mc', diff: 1,
    q: 'Hvem er kendt for denne replik?',
    quote: 'Jeg har en plan!',
    options: ['Egon Olsen', 'Mads Skjern', 'Kaj fra Kaj og Andrea', 'Kjeld Jensen'], answer: 0,
    fact: 'Planen går som bekendt galt i 14 film, før Egon ender i fængsel igen.',
    src: 'https://da.wikipedia.org/wiki/Olsen-banden',
  },
  {
    id: 'x-kultur-02', cat: 'kultur', type: 'mc', diff: 1,
    q: 'Hvilket H.C. Andersen-eventyr gemmer sig her?',
    emoji: '🦆👶🦢',
    options: ['Den grimme ælling', 'Tommelise', 'Svinedrengen', 'Fyrtøjet'], answer: 0,
    fact: 'Eventyret udkom i 1843 og regnes for Andersens mest selvbiografiske.',
    src: 'https://da.wikipedia.org/wiki/Den_grimme_%C3%A6lling',
  },
  {
    id: 'x-kultur-03', cat: 'kultur', type: 'swipe', diff: 2,
    q: 'Sandt eller skrøne om dansk tv?',
    cards: [
      { t: 'Matador består af 24 afsnit', a: true, why: 'Serien blev sendt første gang 1978–1982.' },
      { t: 'Olsen-banden-filmene foregår primært i Aarhus', a: false, why: 'Banden holder til i Valby i København.' },
      { t: 'Det første Dansk Melodi Grand Prix blev holdt i 1957', a: true, why: 'Birthe Wilke og Gustav Winckler vandt.' },
      { t: 'Kylling fra “Bamse og Kylling” er en pingvin', a: false, why: 'Kylling er … en kylling.' },
    ],
    fact: 'Matador er genudsendt så mange gange, at den har sin egen plads i kulturkanonen.',
    src: 'https://da.wikipedia.org/wiki/Matador_(tv-serie)',
  },
  {
    id: 'x-kultur-04', cat: 'kultur', type: 'order', diff: 2,
    q: 'Sæt filmene i rækkefølge efter premiereår',
    top: 'Ældst', bottom: 'Nyest',
    items: [
      { t: 'Festen', note: '1998' },
      { t: 'Italiensk for begyndere', note: '2000' },
      { t: 'Jagten', note: '2012' },
      { t: 'Druk', note: '2020' },
    ],
    fact: 'Druk vandt Oscaren for bedste internationale film i 2021.',
    src: 'https://da.wikipedia.org/wiki/Druk',
  },

  // --- royal ----------------------------------------------------------------
  {
    id: 'x-royal-01', cat: 'royal', type: 'wheel', diff: 1,
    q: 'I hvilken måned har dronning Margrethe fødselsdag?',
    answer: 4,
    fact: 'Hun blev født 16. april 1940 – en uge efter besættelsen.',
    src: 'https://da.wikipedia.org/wiki/Margrethe_2.',
  },
  {
    id: 'x-royal-02', cat: 'royal', type: 'slider', diff: 2,
    q: 'Hvilket år blev Margrethe 2. dronning?',
    min: 1950, max: 1990, step: 1, answer: 1972, tol: 10, unit: '',
    fact: 'Hun blev udråbt fra Christiansborgs balkon 15. januar 1972.',
    src: 'https://da.wikipedia.org/wiki/Margrethe_2.',
  },
  {
    id: 'x-royal-03', cat: 'royal', type: 'mc', diff: 1,
    q: 'Hvad hedder kongeskibet?',
    options: ['Dannebrog', 'Kronborg', 'Valkyrien', 'Fredensborg'], answer: 0,
    fact: 'Kongeskibet Dannebrog blev søsat i 1931 og sejler stadig.',
    src: 'https://da.wikipedia.org/wiki/Kongeskibet_Dannebrog',
  },
  {
    id: 'x-royal-04', cat: 'royal', type: 'letters', diff: 2,
    q: 'På hvilket slot i Sønderjylland holder kongefamilien sommerferie?',
    answer: 'GRÅSTEN', hint: 'Slot',
    fact: 'Slottet blev overdraget til kronprinsparret Frederik og Ingrid i 1935.',
    src: 'https://da.wikipedia.org/wiki/Gr%C3%A5sten_Slot',
  },

  // --- penge ----------------------------------------------------------------
  {
    id: 'x-penge-01', cat: 'penge', type: 'slider', diff: 1,
    q: 'Hvor høj er den danske moms?',
    min: 0, max: 50, step: 1, answer: 25, tol: 10, unit: '%',
    fact: 'Momsen har ligget på 25 procent siden 1992.',
    src: 'https://da.wikipedia.org/wiki/Merv%C3%A6rdiafgift',
  },
  {
    id: 'x-penge-02', cat: 'penge', type: 'pop', diff: 2,
    q: 'Hvad kaldes en 500-kroneseddel i folkemunde?',
    options: ['Plovmand', 'Tudse', 'Hund', 'Flade'], answer: 0,
    fact: 'Navnet stammer fra en gammel seddel med en pløjende bonde på.',
    src: 'https://da.wikipedia.org/wiki/Plovmand',
  },
  {
    id: 'x-penge-03', cat: 'penge', type: 'pairs', diff: 1,
    q: 'Par virksomheden med det, den er kendt for',
    leftTitle: 'Virksomhed', rightTitle: 'Kendt for',
    left: ['LEGO', 'Novo Nordisk', 'Mærsk', 'Carlsberg'],
    right: ['Klodser', 'Medicin', 'Containere', 'Øl'],
    fact: 'Alle fire er grundlagt før 1935 – og alle har stadig hovedsæde i Danmark.',
    src: 'https://da.wikipedia.org/wiki/Danmarks_st%C3%B8rste_virksomheder',
  },
  {
    id: 'x-penge-04', cat: 'penge', type: 'swipe', diff: 1,
    q: 'Sandt eller skrøne om danske penge?',
    cards: [
      { t: 'Danmark bruger euro', a: false, why: 'Danskerne stemte nej i 2000.' },
      { t: 'En tier er en mønt', a: true },
      { t: 'Der findes en dansk 2000-kroneseddel', a: false, why: 'Den største seddel er på 500 kr.' },
      { t: 'Dankortet kom til verden i 1980’erne', a: true, why: 'Det blev lanceret i 1983.' },
    ],
    fact: '1000-kronesedlen blev ugyldig i 2025, så 500-kronesedlen er nu den største.',
    src: 'https://www.nationalbanken.dk/da/vores-arbejde/sedler-og-moenter',
  },

  // --- verden ---------------------------------------------------------------
  {
    id: 'x-verden-01', cat: 'verden', type: 'mc', diff: 1,
    q: 'Hvad hedder Grønlands hovedstad?',
    options: ['Nuuk', 'Ilulissat', 'Sisimiut', 'Qaqortoq'], answer: 0,
    fact: 'Nuuk har knap 20.000 indbyggere – omkring en tredjedel af hele Grønlands befolkning.',
    src: 'https://da.wikipedia.org/wiki/Nuuk',
  },
  {
    id: 'x-verden-02', cat: 'verden', type: 'order', diff: 1,
    q: 'Sæt landene i rækkefølge efter indbyggertal',
    top: 'Flest', bottom: 'Færrest',
    items: [
      { t: 'Tyskland', note: 'ca. 84 mio.' },
      { t: 'Sverige', note: 'ca. 10,5 mio.' },
      { t: 'Danmark', note: 'ca. 6 mio.' },
      { t: 'Island', note: 'ca. 0,4 mio.' },
    ],
    fact: 'Der bor omtrent 14 gange så mange i Tyskland som i Danmark.',
    src: 'https://da.wikipedia.org/wiki/Verdens_lande_efter_indbyggertal',
  },
  {
    id: 'x-verden-03', cat: 'verden', type: 'slider', diff: 2,
    q: 'Hvor mange medlemslande har EU?',
    min: 10, max: 40, step: 1, answer: 27, tol: 6, unit: 'lande',
    fact: 'Tallet faldt fra 28 til 27, da Storbritannien forlod EU i 2020.',
    src: 'https://da.wikipedia.org/wiki/Den_Europ%C3%A6iske_Union',
  },
  {
    id: 'x-verden-04', cat: 'verden', type: 'swipe', diff: 2,
    q: 'Sandt eller skrøne om rigsfællesskabet og verden?',
    cards: [
      { t: 'Færøerne er medlem af EU', a: false, why: 'Færøerne har aldrig været med.' },
      { t: 'Grønland er verdens største ø', a: true },
      { t: 'Danmark var med til at stifte NATO i 1949', a: true },
      { t: 'Island er en del af rigsfællesskabet', a: false, why: 'Island blev helt selvstændigt i 1944.' },
    ],
    fact: 'Grønland meldte sig ud af EF i 1985 efter en folkeafstemning.',
    src: 'https://da.wikipedia.org/wiki/Rigsf%C3%A6llesskabet',
  },

  // --- natur ----------------------------------------------------------------
  {
    id: 'x-natur-01', cat: 'natur', type: 'map', diff: 1,
    q: 'Hvor ligger Møns Klint?',
    lat: 54.966, lon: 12.549, place: 'Møns Klint',
    fact: 'Kridtklinterne rejser sig op til 128 meter over Østersøen.',
    src: 'https://da.wikipedia.org/wiki/M%C3%B8ns_Klint',
  },
  {
    id: 'x-natur-02', cat: 'natur', type: 'slider', diff: 2,
    q: 'Hvor højt er Danmarks højeste naturlige punkt, Møllehøj?',
    min: 50, max: 400, step: 1, answer: 171, tol: 80, unit: 'meter',
    fact: 'Møllehøj er 170,86 meter – og blev først udråbt som højest i 2005.',
    src: 'https://da.wikipedia.org/wiki/M%C3%B8lleh%C3%B8j',
  },
  {
    id: 'x-natur-03', cat: 'natur', type: 'mc', diff: 1, final: true,
    q: 'Hvad er Danmarks nationalfugl?',
    options: ['Knopsvanen', 'Sanglærken', 'Storken', 'Viben'], answer: 0,
    fact: 'Knopsvanen blev valgt i 1984 – inspireret af “Den grimme ælling”.',
    src: 'https://da.wikipedia.org/wiki/Knopsvane',
  },
  {
    id: 'x-natur-04', cat: 'natur', type: 'wheel', diff: 1,
    q: 'I hvilken måned falder årets længste dag?',
    answer: 6,
    fact: 'Sommersolhverv ligger omkring 21. juni, lige før sankthans.',
    src: 'https://da.wikipedia.org/wiki/Solhverv',
  },

  // --- skaevt ---------------------------------------------------------------
  {
    id: 'x-skaevt-01', cat: 'skaevt', type: 'letters', diff: 1,
    q: 'Hvilken tårnhøj kage hører nytårsaften til?',
    answer: 'KRANSEKAGE', hint: 'Marcipan i ringe',
    fact: 'En klassisk kransekage har 18 ringe.',
    src: 'https://da.wikipedia.org/wiki/Kransekage',
  },
  {
    id: 'x-skaevt-02', cat: 'skaevt', type: 'map', diff: 1,
    q: 'Hvor ligger Legoland?',
    lat: 55.735, lon: 9.127, place: 'Billund',
    fact: 'Parken åbnede i 1968 lige ved siden af LEGO-fabrikken.',
    src: 'https://da.wikipedia.org/wiki/Legoland_Billund',
  },
  {
    id: 'x-skaevt-03', cat: 'skaevt', type: 'swipe', diff: 1,
    q: 'Sandt eller skrøne om nytårsaften?',
    cards: [
      { t: 'Kongens nytårstale sendes kl. 18', a: true },
      { t: '“90-års-fødselsdagen” er oprindeligt en dansk sketch', a: false, why: 'Den er britisk og optaget til tysk tv i 1963.' },
      { t: 'Man hopper traditionelt ned fra en stol ved midnat', a: true },
      { t: 'Rådhusklokkerne slår 13 slag nytårsnat', a: false, why: 'Tolv er rigeligt.' },
    ],
    fact: 'Nytårstalen har været holdt hvert år siden 1941.',
    src: 'https://da.wikipedia.org/wiki/Nyt%C3%A5rstale',
  },
  {
    id: 'x-skaevt-04', cat: 'skaevt', type: 'pairs', diff: 2,
    q: 'Par byen med det, den er kendt for',
    leftTitle: 'By', rightTitle: 'Kendt for',
    left: ['Skagen', 'Ribe', 'Odense', 'Roskilde'],
    right: ['Grenen', 'Danmarks ældste by', 'H.C. Andersen', 'Kongegrave i domkirken'],
    fact: 'Ribe kan føres tilbage til begyndelsen af 700-tallet.',
    src: 'https://da.wikipedia.org/wiki/Ribe',
  },
];
