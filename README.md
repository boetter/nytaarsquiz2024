# Nytårsquiz 2026 🎆

Et nytårsshow i browseren for hele familien. Storskærmen er scenen, gæsternes mobiler er
controllere – ingen app, intet login, bare en QR-kode.

- **252 spørgsmål i 20 kategorier** med kilde og en kort historie efter hvert svar
- **Kun os** med fire personlige kategorier: Derhjemme, Derude, I sommerhus og Store begivenheder.
  En af dem er med i hver afstemning, til alle fire er spillet
- **For børn** med Marvel, Demon Slayer, My Hero Academia og Fortnite
- **For forældre** med Roskilde Festival, Popkryds, Årets bedste musikalbum og Midtvejsvalg i USA
- **Året der gik** med de otte oprindelige kategorier om Danmark og verden i 2026
- **9 måder at svare på:** ryst champagneflasken, swipe sandt/skrøne, fyr en raket af mod et tal,
  stabl kransekagen, sæt nålen i Danmarkskortet, drej årshjulet, forbind serpentinerne, saml
  bogstavbomben – og den klassiske med fire svar
- **Dyst i kategorier:** stuen stemmer om næste kategori, alle har én joker, og det hele afgøres i
  Midnatsfinalen, hvor man satser sine point
- **Tre måder at spille på:** show med mobiler (op til 30 spillere), oplæser-tilstand helt uden
  mobiler, og solo på én skærm
- **Kører gratis på Netlify:** statiske filer, én lille funktion og Netlify Blobs. Ingen database,
  ingen websockets, ingen betalingsfunktioner

## Biograftrailer

[Hent traileren til Nytårsquiz 2026](trailer/Nytaarsquiz-2026-Trailer.mp4?raw=true) (MP4, 1 minut, Full HD, 49 MB).
Filmen viser de 16 faktuelle kategorier og stiller to spørgsmål uden at afsløre svarene.

Åbningsscenen bruger [Julian Herzogs foto af Nyhavn](https://commons.wikimedia.org/wiki/File:Nyhavn_Copenhagen_2014_07.jpg)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Fotoet er beskåret og animeret med fyrværkeri og et ur.

## Sådan spiller I

1. Åbn forsiden på tv'et eller en bærbar koblet til tv'et, og vælg **Start showet** (`/tv`).
2. Gæsterne scanner QR-koden med mobilen – eller går ind på forsiden og taster rumkoden på fire bogstaver.
   En tablet eller bærbar kan også bruges i stedet for en mobil, og mobilen kan holdes både på
   højkant og på langs.
3. Vælg **Kategorier** for at spille med alle emner, en hel gruppe eller din egen blanding.
   Om muligt får hver gruppe en plads i afstemningen. Finalen kommer fra de valgte emner.
4. Vælg længde, og tryk **Start showet**. Showet kører af sig selv. Værten kan altid trykke videre.

**Prøv en temarunde** ved at trykke på en kategori på forsiden og vælge storskærm eller solo.
Så får I fem spørgsmål og en finale i samme emne. I kan også gå direkte til en kategori med
fx `/tv?tema=fortnite` eller `/solo?tema=popkryds`.

| Længde   | Runder × spørgsmål | Varer ca. |
| -------- | ------------------ | --------- |
| Kvik     | 3 × 4 + finale     | 15 min.   |
| Klassisk | 4 × 5 + finale     | 30 min.   |
| Stor     | 6 × 5 + finale     | 45 min.   |
| Maraton  | 8 × 6 + finale     | 75 min.   |
| Det hele | alle 252 spørgsmål | 6–7 timer, fordelt over flere gange |

**Pause:** Tryk `P` på storskærmen, eller ❚❚ på værtens mobil. Et igangværende spørgsmål bliver spillet
færdigt først. Så kan I lukke alt og fortsætte en anden dag: Åbn `/tv` i samme browser på samme computer, og
tryk **Fortsæt**. Rumkoden er den samme, og mobilerne finder deres point igen – også en ny mobil, hvis man
skriver samme navn som sidst. Spillet ligger i browserens lager i op til 90 dage, så ryd ikke browserdata,
og brug ikke et privat vindue. Starter I et nyt spil imens, bliver det gamle liggende på en liste.

**Taster på storskærmen:** mellemrum/Enter/→ = videre · `P` = pause · `A` = auto til/fra · `M` = lyd til/fra ·
`F` = fuld skærm · `1` `2` `3` = vælg kategori (uden spillere). Værten kan også styre showet fra sin
egen mobil via fjernbetjenings-linket på storskærmen.

**Uden mobiler:** Start showet uden spillere, så bliver storskærmen en klassisk oplæser-quiz –
svarmulighederne vises på skærmen, og facit afsløres, når tiden er gået.

**Alene:** `/solo` er hele quizzen på én skærm med personlig rekord for hver temarunde eller kombination af gruppe og spillængde.

Spillet husker, hvilke spørgsmål I har haft, så næste omgang byder på nye. Genindlæser nogen siden
eller slukker skærmen, kommer de ind igen med samme navn og point.

## Kør den lokalt

Kræver Node 20 eller nyere.

```bash
npm install
```

```bash
npm run dev
```

Åbn `http://localhost:8888`. Serveren skriver også adressen på dit lokale netværk, så mobiler på
samme wifi kan være med. Rummene ligger i hukommelsen og forsvinder, når serveren stoppes.

## Læg den på Netlify (gratisplanen)

1. Opret et nyt projekt på Netlify, og vælg dette repository.
2. Netlify læser `netlify.toml`: byggekommando `npm run build` (validerer spørgsmålene), mappen
   `site/` udgives, og funktionen i `netlify/functions/` kommer med. Der skal ikke sættes
   miljøvariabler eller slås tilvalg til – Netlify Blobs virker af sig selv.
3. Udgiv. Storskærmen er `/tv`, mobilerne `/spil`, solo `/solo`.

**Forbrug på gratisplanen** (Netlifys kreditmodel, læst i deres dokumentation december 2026:
300 kreditter om måneden, og projektet sættes på pause, hvis de slipper op):

| Hvad                                 | Koster                         |
| ------------------------------------ | ------------------------------ |
| Hver udgivelse til produktion        | 15 kreditter                   |
| Forhåndsvisning af en pull request   | 0 kreditter                    |
| En times show med 12 mobiler         | ca. 10–20 kreditter (overslag) |
| En times show med 30 mobiler         | ca. 25–45 kreditter (overslag) |
| Solo og forside (kun statiske filer) | næsten ingenting               |

Overslaget er regnet ud fra, hvor tit skærmene spørger serveren: omkring 25.000 forespørgsler i
timen med 12 mobiler. Det dækker funktionstid (10 kreditter pr. GB-time), forespørgsler (2 pr.
10.000) og trafik (20 pr. GB); spændet skyldes, at funktionstiden pr. forespørgsel svinger.
Mobilerne spørger kun, når noget kan have ændret sig, og skærme, der er slukket, spørger slet
ikke. Bliver et show stående åbent, sætter storskærmen selv tempoet ned: et glemt faneblad koster
et par kreditter det første døgn og under én om dagen derefter.

Det er udgivelserne, der koster: saml rettelser, og udgiv dem på én gang i stedet for mange små –
så rækker en måned til nytårsaften mange gange.

Vil du prøve funktionen lokalt præcis som på Netlify: `npx netlify dev`.

## Ret eller tilføj spørgsmål

Spørgsmålene ligger i `site/data/questions/<kategori>.js` – én fil pr. kategori. Formatet for alle
ni svarformer står øverst i `site/js/game/schema.js`. Et eksempel:

```js
{
  id: 'politik-02', cat: 'politik', type: 'mc', diff: 2,
  q: 'Hvem blev valgets stemmesluger med 50.819 personlige stemmer?',
  options: ['Mette Frederiksen', 'Morten Messerschmidt', 'Alex Vanopslagh', 'Lars Løkke Rasmussen'],
  answer: 1,
  fact: 'I 2022 fik han 6.722. …',
  src: 'https://www.dr.dk/…',
  when: '2026-03-24',
},
```

Handler spørgsmålet om jer selv, så skriv `own: true` i stedet for `src`. Facitkortet viser da “Husker I?”
og “Kilde: os selv”.

Tjek banken, når du har rettet:

```bash
npm run validate
```

Valideringen kører også ved hver udgivelse, så en fejl i et spørgsmål stopper udgivelsen i stedet
for at ødelægge aftenen. Kategorierne står i `site/data/categories.js`.

## Test

```bash
npm test
```

Enhedstest af spilmotor, pointregler, bedømmelse af svar, serverlogik og netlag.

```bash
npm run e2e
```

Gennemspilninger i en rigtig browser: et helt spil på storskærmen, på mobilen og i solo, forsiden
og hver svarform for sig – også betjent på små telefoners lave skærme, på tablets og på en mobil
holdt på langs. Dertil et tjek af, at ingen tekst bliver klippet på små telefoner i noget
spørgsmål, og at hver fase kan være på skærmen på små telefoner – også hos værten, hvor
fjernbetjeningen tager sin del af pladsen. Det hele tager omkring tre kvarter. De
kræver Playwright med Chromium, som med vilje ikke står i `package.json`, så en udgivelse ikke
skal hente det. Hent det én gang:

```bash
npm install --no-save playwright
```

```bash
npx playwright install chromium
```

Har du rettet eller tilføjet spørgsmål, kan du nøjes med tjekket af, at teksterne kan være på en
lille telefon (ca. tre minutter):

```bash
node tests/e2e/run.mjs phone-fit
```

Vil du se storskærmen med en fuld stue uden at samle ti mobiler, så start et rum på `/tv`, og send
bot-spillere ind med rumkoden:

```bash
node tools/bot-players.mjs --base http://localhost:8888 --code KODE --n 8 --fx
```

Med `--quick` svarer botterne med det samme, så en hel aften kan spilles igennem på få minutter.

Hver scene kan også åbnes direkte uden server-rum, fx `tv.html?demo=reveal&players=8` eller
`spil.html?demo=wager`. `dev.html` viser hver svarform for sig.

## Sådan er den bygget

```
site/                 det, der udgives (ingen frontend-build)
  index.html          forsiden
  tv.html             storskærmen – kører spilmotoren og er showets vært
  spil.html           mobilen – controller
  solo.html           solo – samme motor, lokalt
  data/               kategorier og spørgsmål
  js/game/            spilmotor, pointregler, bedømmelse, protokol
  js/mechanics/       de ni svarformer (mobil-input, scene og afsløring)
  js/tv/ js/phone/ js/solo/ js/landing/   de fire flader
  js/ui/ js/fx/ js/net/ js/lib/           UI-kit, fyrværkeri og lyd, netlag, hjælpere
  css/ fonts/ img/    designsystemet "Midnat & konfetti"
  2024/               den gamle quiz fra 2024
netlify/functions/    api.mjs – tynd adapter fra Netlify Blobs til serverlogikken
server/               room-logic.mjs – rum, spillere og tilstand (ren logik, testet)
tools/                udviklingsserver, validering, botter
tests/                enhedstest og gennemspilninger
```

Storskærmen ejer spillet: den kører motoren og udgiver den offentlige tilstand til serveren, som
kun er et opslagsværk. Mobilerne henter tilstanden og sender deres svar. Hvert spørgsmål
annonceres fire sekunder før uret starter, og urene synkroniseres mod serveren, så alle starter
samtidig uden websockets. Ingen cookies, ingen sporing, ingen persondata ud over det navn, man
selv skriver.

Preact og htm ligger samlet i `site/js/vendor/` (genskabes med `npm run vendor`). Skrifterne
Fredoka, Fraunces og Bricolage Grotesque er lagt med i `site/fonts/` under SIL Open Font License.
Danmarkskortet i `site/data/dkmap.js` er bygget af kystlinjerne i GSHHG (© Wessel & Smith, LGPL v3)
og landegrænsen fra Natural Earth (public domain) med `tools/build-dkmap.mjs`.

## Quizzen fra 2024

Den gamle quiz ligger uændret på `/2024/`.

## Licens

MIT
