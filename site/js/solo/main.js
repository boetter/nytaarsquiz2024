// Indgangen til solo.html: demo-tilstand (uden lager) eller det rigtige solospil.
const params = new URLSearchParams(location.search);
const host = document.getElementById('app');

function fail(e) {
  if (host) host.innerHTML = '<div class="ph-fatal"><p><b>Ups – quizzen gik i stå.</b></p><p>Genindlæs siden. Dit spil er gemt.</p></div>';
  setTimeout(() => {
    throw e;
  });
}

if (params.has('demo')) import('./demo.js').then((m) => m.startSoloDemo(host, params)).catch(fail);
else import('./app.js').then((m) => m.startSolo(host)).catch(fail);
