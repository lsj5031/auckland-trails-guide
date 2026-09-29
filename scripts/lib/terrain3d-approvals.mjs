/**
 * 3D terrain approval — the single source of truth behind the
 * `terrain3d.eligible` data stamp.
 *
 *   - scripts/sync-trails.mjs   stamps `eligible` from `is3dApproved(id)`
 *   - scripts/verify-trails.mjs errors when stamp and approval disagree
 *   - src/tile-provider.ts      gates only on the stamp (+ the
 *     VITE_ENABLE_3D_TERRAIN rollback switch) — no separate allowlist
 *
 * APPROVE_ALL_ROUTES ships 3D on every trail, matching `npm run dev`. Set it
 * to false and edit APPROVED_3D_ROUTES to narrow the rollout, then re-run
 * `npm run sync-trails -- --offline`. See docs/terrain-validation.md.
 */
export const APPROVE_ALL_ROUTES = true;

/** Used only when APPROVE_ALL_ROUTES is false. */
export const APPROVED_3D_ROUTES = [
  'rangitoto-summit',
  'westhaven-promenade',
];

export function is3dApproved(id) {
  return APPROVE_ALL_ROUTES || APPROVED_3D_ROUTES.includes(id);
}
