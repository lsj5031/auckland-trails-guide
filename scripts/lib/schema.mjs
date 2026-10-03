/**
 * YAML schema for trails/*.yaml, backed by the `yaml` parser and Zod.
 *
 * This replaces the hand-rolled YAML parser that used to live in
 * sync-trails.mjs. `parseTrailYaml` parses a file and validates it against the
 * schema, so typos like `familyBiking: flase` or a missing parking coordinate
 * fail loudly at sync time instead of silently corrupting the generated data.
 */
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const coordinateSchema = z.object({
  lng: z.number(),
  lat: z.number(),
}).strict();

const parkingSchema = z.object({
  name: z.string(),
  description: z.string(),
  coordinate: coordinateSchema,
}).strict();

const councilSourceSchema = z.object({
  objectId: z.number().int().positive(),
  itemId: z.number().int().positive().optional(),
}).strict();

const sourceSchema = z.object({
  osmRelation: z.number().int().positive().optional(),
  osmWays: z.array(z.number().int().positive()).optional(),
  gpxFile: z.string().optional(),
  manual: z.array(z.tuple([z.number(), z.number()])).optional(),
  council: councilSourceSchema.optional(),
  sourceUrl: z.string().optional(),
}).strict().refine(
  (source) => [source.osmRelation, source.osmWays, source.gpxFile, source.manual, source.council]
    .filter((value) => value !== undefined).length === 1,
  { message: 'source must define exactly one of osmRelation, osmWays, gpxFile, manual, or council' },
);

const knownIssueSchema = z.object({
  code: z.string().min(1),
  reason: z.string().optional(),
  acknowledgedOn: z.string().optional(),
  /** Evidence hash the acknowledgement was reviewed against (see audit-meta.mjs).
   *  When the underlying evidence changes, verify-trails stops honouring the
   *  acknowledgement until it is re-reviewed with the new hash. */
  evidenceHash: z.string().optional(),
  /** Review-by date (YYYY-MM-DD) for time-sensitive acknowledgements. */
  expiresOn: z.string().optional(),
}).strict();

export const trailInputSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string(),
  distanceKm: z.number().positive(),
  difficulty: z.enum(['Easy', 'Moderate', 'Hard']),
  familyBiking: z.boolean(),
  paceMinPerKm: z.number().positive().optional(),
  durationMinutes: z.number().positive().optional(),
  /** Authored journey shape; geometry inference is used when absent.
   *  'out-and-back-traced': geometry already contains both legs — never doubled. */
  journeyType: z.enum(['loop', 'one-way', 'out-and-back', 'out-and-back-traced', 'unknown']).optional(),
  parking: parkingSchema,
  source: sourceSchema,
  access: z.object({
    notes: z.array(z.string().min(1)).min(1),
    sourceUrl: z.string().url().refine((url) => new URL(url).protocol === 'https:', 'Use an HTTPS visitor page'),
    checkedOn: z.string().date(),
  }).strict().optional(),
  geometrySource: z.enum(['council', 'official-map-trace', 'osm', 'manual']).optional(),
  quality: z.enum(['verified', 'partial', 'manual-review-needed']).optional(),
  reviewedOn: z.string().optional(),
  sourceIds: z.array(z.string()).optional(),
  reviewNotes: z.string().optional(),
  knownIssues: z.array(knownIssueSchema).optional(),
}).strict();

/**
 * Parse + validate a trails/*.yaml file. Returns the validated input or throws
 * an Error with a readable, per-field explanation of what is wrong.
 */
export function parseTrailYaml(text, filePath) {
  let raw;
  try {
    raw = parseYaml(text);
  } catch (err) {
    throw new Error(`Invalid YAML in ${filePath}: ${err.message}`);
  }
  if (raw === null || typeof raw !== 'object') {
    throw new Error(`Empty or non-mapping YAML in ${filePath}`);
  }

  const result = trailInputSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid trail schema in ${filePath}:\n${details}`);
  }
  return result.data;
}
