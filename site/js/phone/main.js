// Indgangen til spil.html: demo-tilstand (uden net og lager) eller det rigtige spil.
// Demo-koden importeres dynamisk, så den rigtige mobil aldrig henter simulatoren,
// og demoen aldrig rører localStorage (lib/storage.js prøver lageret ved indlæsning).

const params = new URLSearchParams(location.search);
const host = document.getElementById('app');

function fail(e) {
  // Sidste udvej: vis en venlig besked i stedet for en hvid skærm.
  if (host) {
    host.innerHTML = '<div class="ph-fatal"><p><b>Ups – mobilen gik i stå.</b></p><p>Genindlæs siden. Din plads i spillet er gemt.</p></div>';
  }
  setTimeout(() => {
    throw e;
  });
}

if (params.has('demo')) {
  import('./demo.js').then((m) => m.startPhoneDemo(host, params)).catch(fail);
} else {
  import('./app.js').then((m) => m.startPhone(host, params)).catch(fail);
}
