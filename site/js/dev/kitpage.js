// "Kitchen sink": alle kit-komponenter i alle tilstande (dev.html?view=kit).
import { html, useState, useEffect } from '../vendor/preact-htm.js';
import {
  Button, Paper, CategoryBadge, MechanicBadge, Avatar, PlayerChip, PlayerRow, Clock, TimeBar, FitText,
  Stamp, Points, FactCard, ConfettiBits, Serpentine, Countdown321, catStyle,
} from '../ui/kit.js';
import { CATEGORIES } from '../../data/categories.js';
import { MECHANICS } from '../mechanics/index.js';
import { makePlayers } from './fake.js';
import { qrSvg } from '../vendor/qr.js';

/** Et ur, der kører i ring: fra `from` ms inde til `to` ms inde i et forløb på `total` ms. */
function loopClock(total, from, to) {
  const t0 = Date.now();
  const startsAt = t0;
  const endsAt = t0 + total;
  const now = () => startsAt + from + ((Date.now() - t0) % (to - from));
  return { startsAt, endsAt, now };
}

function Looping321() {
  const [base, setBase] = useState(() => Date.now() + 3200);
  useEffect(() => {
    const id = setInterval(() => setBase(Date.now() + 3200), 4200);
    return () => clearInterval(id);
  }, []);
  return html`<${Countdown321} to=${base} now=${Date.now} />`;
}

const Sec = ({ title, children }) => html`<section class="kit-sec"><h2>${title}</h2>${children}</section>`;
const Cell = ({ label, children }) => html`<div class="kit-cell">${children}<small>${label}</small></div>`;

export function KitPage() {
  const ps = makePlayers(30);
  const run = loopClock(20000, 0, 14000);
  const warn = loopClock(20000, 14500, 20000);
  const zero = loopClock(20000, 19000, 22500);
  const bar = loopClock(20000, 9000, 20500);
  const [, setAns] = useState(0);
  const [answered, setAnswered] = useState([]);
  useEffect(() => {
    const id = setInterval(() => setAnswered((a) => (a.length >= 8 ? [] : ps.slice(0, a.length + 1).map((p) => p.pid))), 700);
    return () => clearInterval(id);
  }, []);

  return html`<div class="kit" style=${catStyle('sport')}>
    <h1 class="kit-h">Midnat <span>&</span> konfetti — UI-kit</h1>

    <${Sec} title="Knapper">
      <div class="kit-row">
        ${['gold', 'paper', 'cat', 'danger', 'ghost'].map((v) => html`<${Button} variant=${v}>${v === 'gold' ? 'Start showet' : v === 'paper' ? 'Videre' : v === 'cat' ? 'Stem på den' : v === 'danger' ? 'Afslut spil' : 'Tilbage'}<//>`)}
      </div>
      <div class="kit-row">
        <${Button} size="sm">Lille<//>
        <${Button} size="md" icon="🔒">Lås svar<//>
        <${Button} size="lg" icon="🎆">Fyr den af<//>
        <${Button} size="lg" disabled icon="🔒">Lås svar (deaktiveret)<//>
        <${Button} size="md" class="is-pressed">Trykket ned<//>
      </div>
      <div style=${{ width: '28rem' }}><${Button} size="lg" block>Blok-knap<//></div>
    <//>

    <${Sec} title="Papir">
      <div class="kit-row">
        <${Paper} style=${{ width: '18rem' }}><b>Plain</b><p>Cremet papir, blækstreg, hård skygge.</p><//>
        <${Paper} variant="cat" style=${{ width: '18rem' }}><b>Cat</b><p>Kategoriens farve (--cat).</p><//>
        <${Paper} variant="gold" style=${{ width: '18rem' }}><b>Gold</b><p>Til facit og vinderen.</p><//>
        <${Paper} variant="ink" style=${{ width: '18rem' }}><b>Ink</b><p>Papir på nat.</p><//>
        <${Paper} tilt="l" texture style=${{ width: '18rem' }}><b>Tilt l + tekstur</b><p>Til hero-kort og pynt.</p><//>
        <${Paper} tilt="r" variant="cat" style=${{ width: '18rem' }}><b>Tilt r</b><p>Højst ±2°.</p><//>
      </div>
    <//>

    <${Sec} title="Mærker">
      <div class="kit-row">${CATEGORIES.map((c) => html`<${CategoryBadge} cat=${c.id} />`)}</div>
      <div class="kit-row">
        <${CategoryBadge} cat="politik" size="sm" /><${CategoryBadge} cat="kultur" size="lg" />
      </div>
      <div class="kit-row">${Object.values(MECHANICS).map((m) => html`<${MechanicBadge} mechanic=${m} />`)}</div>
      <div class="kit-row"><${MechanicBadge} mechanic=${MECHANICS.swipe} verb size="lg" /><${MechanicBadge} mechanic=${MECHANICS.mc} size="sm" /></div>
    <//>

    <${Sec} title="Avatarer og bordkort">
      <div class="kit-row">
        ${['xs', 'sm', 'md', 'lg', 'xl'].map((s, i) => html`<${Cell} label=${s}><${Avatar} emoji=${ps[i].avatar} color=${ps[i].color} size=${s} /><//>`)}
      </div>
      <div class="kit-row" style=${{ paddingTop: '1.5rem' }}>
        <${Cell} label="normal"><${PlayerChip} player=${ps[0]} size="lg" /><//>
        <${Cell} label="answered"><${PlayerChip} player=${ps[1]} size="lg" answered /><//>
        <${Cell} label="leader + score"><${PlayerChip} player=${ps[2]} size="lg" leader score=${4350} /><//>
        <${Cell} label="away"><${PlayerChip} player=${ps[3]} size="lg" away /><//>
        <${Cell} label="md"><${PlayerChip} player=${ps[4]} size="md" score=${1200} /><//>
        <${Cell} label="sm (langt navn)"><${PlayerChip} player=${Object.assign({}, ps[5], { name: 'Hans-Christian' })} size="sm" answered /><//>
        <${Cell} label="avatar"><${PlayerChip} player=${ps[6]} size="avatar" answered leader /><//>
      </div>
      ${[2, 8, 16, 30].map((n) => html`<${Cell} label=${`PlayerRow · ${n} spillere (svarer på skift)`}>
        <div style=${{ width: '90rem', paddingTop: '1rem' }}><${PlayerRow} players=${ps.slice(0, n)} answered=${answered} leader=${ps[0].pid} /></div>
      <//>`)}
    <//>

    <${Sec} title="Tid">
      <div class="kit-row">
        <${Cell} label="Clock · kører"><${Clock} ...${run} /><//>
        <${Cell} label="Clock · ≤ 5 s"><${Clock} ...${warn} /><//>
        <${Cell} label="Clock · klokken slår"><${Clock} ...${zero} /><//>
        <${Cell} label="Countdown321"><div style=${{ width: '14rem', height: '11rem' }}><${Looping321} /></div><//>
      </div>
      <div class="kit-row"><div style=${{ width: '30rem' }}><${TimeBar} ...${bar} /></div></div>
    <//>

    <${Sec} title="Stempler og point">
      <div class="kit-row">
        <${Stamp} tone="ok" size="lg">Rigtigt<//>
        <${Stamp} tone="bad" size="lg" tilt=${6}>Forkert<//>
        <${Stamp} tone="ok">Sandt<//>
        <${Stamp} tone="bad">Skrøne<//>
        <${Stamp} tone="gold" size="lg" tilt=${-4}>Tæt på!<//>
        <${Stamp} tone="mist">Intet svar<//>
        <${Paper} style=${{ padding: '1rem 2rem' }}><${Stamp} tone="ink" size="lg">Godkendt<//><//>
      </div>
      <div class="kit-row">
        <${Points} value=${870} />
        <${Points} value=${1740} joker streak=${4} bonus=${100} />
        <${Points} value=${0} />
        <${Points} value=${-300} size="md" />
      </div>
    <//>

    <${Sec} title="Faktakort">
      <div class="kit-row" style=${{ alignItems: 'flex-start' }}>
        <div style=${{ width: '36rem', fontSize: '1.3rem' }}><${FactCard} answer="179" fact="175 vælges i Danmark, to i Grønland og to på Færøerne." src="https://da.wikipedia.org/wiki/Folketinget" /></div>
        <div style=${{ width: '60rem', height: '11rem', fontSize: '1.3rem' }}><${FactCard} class="k-fact--wide" answer="Den grimme ælling" fact="Eventyret udkom i 1843 og regnes for Andersens mest selvbiografiske." src="https://da.wikipedia.org/wiki/Den_grimme_%C3%A6lling" /></div>
      </div>
    <//>

    <${Sec} title="FitText">
      <div class="kit-row">
        ${['Kort spørgsmål?', 'Et noget længere spørgsmål, der skal skrumpe lidt for at passe i kassen her?', 'Et meget langt spørgsmål på næsten halvandet hundrede tegn, som skal kunne stå på storskærmen uden at blive skåret af, uanset hvad der sker i aften?'].map((t) => html`
          <div class="kit-box"><${FitText} max=${3.3} min=${1.2} style=${{ height: '100%', fontWeight: 700, lineHeight: 1.12, padding: '0.8rem' }}>${t}<//></div>`)}
      </div>
    <//>

    <${Sec} title="Pynt">
      <div class="kit-row">
        <${Cell} label="ConfettiBits edges"><div class="kit-box"><${ConfettiBits} seed="a" count=${22} /></div><//>
        <${Cell} label="ConfettiBits corners"><div class="kit-box"><${ConfettiBits} seed="b" count=${16} zone="corners" scale=${1.4} /></div><//>
        <${Cell} label="ConfettiBits full"><div class="kit-box"><${ConfettiBits} seed="c" count=${30} zone="full" /></div><//>
      </div>
      <div class="kit-row">
        ${['gold', 'red', 'cyan', 'pink'].map((c, i) => html`<div style=${{ width: '20rem' }}><${Serpentine} color=${c} seed=${'s' + i} loops=${2 + i} /></div>`)}
      </div>
    <//>

    <${Sec} title="QR-kode (vendor/qr.js)">
      <div class="kit-row">
        <div class="kit-qr" dangerouslySetInnerHTML=${{ __html: qrSvg('https://nytaarsquiz.example/spil?rum=KXQT', { border: 0 }) }}></div>
        <div class="kit-qr" style=${{ color: 'var(--gold)', background: 'var(--ink-2)' }} dangerouslySetInnerHTML=${{ __html: qrSvg('KXQT', { border: 1 }) }}></div>
      </div>
    <//>
  </div>`;
}
