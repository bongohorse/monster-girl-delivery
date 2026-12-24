/**
 * Address of a file below `public/assets`. Those files keep their names across releases, so the
 * fingerprint keeps a browser from pairing new code with artwork or sound from its cache.
 */
export const publicAssetUrl = (path: string): string =>
  typeof __MGD_ASSET_REVISION__ === 'string'
    ? `assets/${path}?v=${__MGD_ASSET_REVISION__}`
    : `assets/${path}`;
