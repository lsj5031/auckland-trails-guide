/**
 * Routes approved to offer 3D terrain in production — the single source of
 * truth behind the `terrain3d.eligible` data stamp.
 *
 *   - scripts/sync-trails.mjs   stamps `eligible` from this list
 *   - scripts/verify-trails.mjs errors when the stamp and this list disagree
 *   - src/tile-provider.ts      uses it as the default stage allowlist, so an
 *     approved route actually gets the toggle (VITE_3D_ROUTE_ALLOWLIST still
 *     widens it for a later rollout stage; the stamp stays the hard gate)
 *
 * Widening the rollout = add an id here and re-run
 * `npm run sync-trails -- --offline`. Approval means the route has been
 * reviewed for hosted terrain — see docs/terrain-validation.md.
 */
export const APPROVED_3D_ROUTES = [
  'rangitoto-summit',
  'westhaven-promenade',
];
