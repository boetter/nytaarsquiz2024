// Lille konfettibrag ved rigtigt svar. Fyrværkeri-modulet hentes først, når det skal bruges.

export function makeCelebrate() {
  let sky = null;
  let loading = null;
  return () => {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (sky) {
      sky.confetti({ x: 0.5, y: 0.22, count: 70, power: 0.8 });
      return;
    }
    if (loading) return;
    loading = import('../fx/fireworks.js')
      .then((m) => {
        const host = document.createElement('div');
        host.className = 'sky-layer is-front';
        document.body.appendChild(host);
        sky = m.createSky(host, { maxParticles: 600 });
        sky.confetti({ x: 0.5, y: 0.22, count: 70, power: 0.8 });
      })
      .catch(() => {});
  };
}

