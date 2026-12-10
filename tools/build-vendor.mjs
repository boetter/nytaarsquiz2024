// Bygger de to vendor-bundter i site/js/vendor/ (køres manuelt: `npm run vendor`).
// Resultatet committes — der er ingen build ved deploy.
//   site/js/vendor/preact-htm.js  Preact 10 + hooks + htm (html bundet til h)
//   site/js/vendor/qr.js          qrSvg(text, { border }) → SVG-streng (uqr)

import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'site/js/vendor');

const common = {
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2019', 'safari14'],
  platform: 'browser',
  legalComments: 'none',
  absWorkingDir: root,
  nodePaths: [path.join(root, 'node_modules')],
  logLevel: 'info',
};

const preactEntry = `
import { h, render, Fragment, Component, createContext, createRef, toChildArray } from 'preact';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useReducer, useContext } from 'preact/hooks';
import htm from 'htm';
export const html = htm.bind(h);
export { h, render, Fragment, Component, createContext, createRef, toChildArray,
  useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useReducer, useContext };
`;

const qrEntry = `
import { encode } from 'uqr';
/**
 * QR-kode som SVG-streng. Mørke moduler tegnes i currentColor, baggrunden er gennemsigtig,
 * så koden farves med CSS (color: …). Ét samlet <path> → skarp og let.
 * @param {string} text
 * @param {{ border?: number, ecc?: 'L'|'M'|'Q'|'H' }} [opts]
 * @returns {string}
 */
export function qrSvg(text, opts = {}) {
  const border = opts.border == null ? 1 : opts.border;
  const qr = encode(String(text), { ecc: opts.ecc || 'M', border });
  const n = qr.size;
  let d = '';
  for (let y = 0; y < n; y++) {
    const row = qr.data[y];
    let x = 0;
    while (x < n) {
      if (row[x]) {
        let w = 1;
        while (x + w < n && row[x + w]) w++;
        d += 'M' + x + ' ' + y + 'h' + w + 'v1h-' + w + 'z';
        x += w;
      } else x++;
    }
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n +
    '" shape-rendering="crispEdges" role="img" aria-label="QR-kode"><path fill="currentColor" d="' + d + '"/></svg>';
}
`;

const banner = (what) => `/* ${what} — genereret af tools/build-vendor.mjs. Ret ikke i hånden. */`;

await build({
  ...common,
  stdin: { contents: preactEntry, resolveDir: root, sourcefile: 'preact-htm-entry.js', loader: 'js' },
  outfile: path.join(outDir, 'preact-htm.js'),
  banner: { js: banner('Preact 10 + preact/hooks + htm (MIT)') },
});

await build({
  ...common,
  stdin: { contents: qrEntry, resolveDir: root, sourcefile: 'qr-entry.js', loader: 'js' },
  outfile: path.join(outDir, 'qr.js'),
  banner: { js: banner('uqr (MIT) → qrSvg()') },
});

console.log('vendor: færdig');
