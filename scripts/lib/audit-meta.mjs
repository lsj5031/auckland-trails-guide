/**
 * Shared audit-report metadata helpers (Milestone A4).
 *
 * Every generated audit report (elevation cross-check, route audit) records:
 *  - a schema version and generator identity,
 *  - the generation time (never part of content hashes), and
 *  - per-trail input hashes over exactly the data the assessment judged
 *    (geometry + profile + comparison-relevant fields).
 *
 * verify-trails.mjs recomputes these hashes and treats a mismatch as stale
 * evidence: the report must then be regenerated before its judgements count.
 *
 * Hashes use stableStringify (sorted keys), so they are deterministic across
 * processes and do not change when unrelated fields move.
 */
import { createHash } from 'node:crypto';
import { stableStringify } from './elevation.mjs';

export const AUDIT_SCHEMA_VERSION = 2;

/** 12-char hex content hash of any JSON-serialisable value. */
export function contentHashOf(value) {
  return createHash('sha256').update(stableStringify(value)).digest('hex').slice(0, 12);
}

/**
 * The inputs an elevation assessment judges: geometry, the profile itself, and
 * the declared distance (the profile's distance axis derives from it).
 * Metadata like descriptions/durations is deliberately excluded: editing it
 * must not invalidate elevation evidence.
 */
export function elevationInputHash(trail) {
  return contentHashOf({
    path: trail.path,
    elevationProfile: trail.elevationProfile,
    distanceKm: trail.distanceKm,
  });
}

/**
 * Report header. `generator` identifies the producing script; generation time
 * is recorded for humans but is never part of any validity check.
 */
export function reportHeader(generator, extra = {}) {
  return {
    schemaVersion: AUDIT_SCHEMA_VERSION,
    generator,
    generatedOn: new Date().toISOString(),
    ...extra,
  };
}
