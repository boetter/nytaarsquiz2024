// ============================================================================
// Netlify Function (v2) — tynd adapter: Netlify Blobs → lager-interfacet i
// server/room-logic.mjs. Al logik bor dér; her pakkes kun ind.
//
// Stærk konsistens er nødvendig (standard er "eventual" med op til 60 s
// forsinkelse). Butikken er site-wide og ligger i standardregionen us-east-2,
// samme sted som gratisplanens funktioner (cmh/Ohio) → korte blob-kald.
// ============================================================================

import { getStore } from '@netlify/blobs';
import { handleApi } from '../../server/room-logic.mjs';

/** Pak en @netlify/blobs-Store ind i rumlogikkens lager-interface. */
export function wrapBlobStore(blobs) {
  return {
    async get(key) {
      const got = await blobs.getWithMetadata(key, { type: 'json' });
      return got ? { value: got.data, etag: got.etag } : null;
    },
    async set(key, value, cond = {}) {
      const opts = cond.ifMatch ? { onlyIfMatch: cond.ifMatch } : cond.ifNew ? { onlyIfNew: true } : undefined;
      const res = await blobs.setJSON(key, value, opts);
      return { modified: res ? res.modified !== false : true, etag: res && res.etag };
    },
    async list(prefix) {
      const { blobs: items } = await blobs.list({ prefix });
      return items.map((b) => ({ key: b.key, etag: b.etag }));
    },
    async delete(key) {
      await blobs.delete(key);
    },
  };
}

export function openStore(options = {}) {
  return wrapBlobStore(getStore({ name: 'rooms', consistency: 'strong', ...options }));
}

// Rummenes meta (værtsnøglens hash) ændrer sig aldrig; en varm funktion-instans
// husker det et stykke tid og sparer et blob-opslag pr. værtskald.
const metaCache = new Map();

export default async (req, context) => {
  try {
    // Butikken åbnes pr. kald: miljøet (token m.m.) sættes af Netlify pr. kald.
    const store = openStore();
    return await handleApi(req, store, {
      metaCache,
      waitUntil: context && typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined,
    });
  } catch (err) {
    console.error('api: uventet fejl', err);
    return new Response(
      JSON.stringify({ error: 'server_error', message: 'Der skete en fejl på serveren.', now: Date.now() }),
      { status: 500, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } },
    );
  }
};

export const config = { path: '/api/*' };
