/**
 * Simple GPX 1.1 parser. Extracts track points and elevation data.
 * Returns the concatenated trkpt sequence as a flat Coordinate[] array.
 */
import fs from 'node:fs';

/**
 * Parse a GPX file and return its track points.
 * Returns { path: Coordinate[], embeddedElevation: number[] | null }
 */
export function parseGpx(filePath) {
  const xml = fs.readFileSync(filePath, 'utf8');

  // Extract all <trkpt> elements using regex (simple, no XML parser needed)
  const trkptPattern = /<trkpt\s+lat="([^"]*)"\s+lon="([^"]*)">([\s\S]*?)<\/trkpt>/g;
  const points = [];
  const elevations = [];
  let hasElevation = false;
  let match;

  while ((match = trkptPattern.exec(xml)) !== null) {
    const lat = parseFloat(match[1]);
    const lng = parseFloat(match[2]);
    const inner = match[3];

    points.push({ lat, lng });

    const eleMatch = /<ele>([\d.]+)<\/ele>/.exec(inner);
    if (eleMatch) {
      elevations.push(parseFloat(eleMatch[1]));
      hasElevation = true;
    }
  }

  // Also try <wpt> elements as fallback
  if (points.length === 0) {
    const wptPattern = /<wpt\s+lat="([^"]*)"\s+lon="([^"]*)"/g;
    while ((match = wptPattern.exec(xml)) !== null) {
      points.push({ lat: parseFloat(match[1]), lng: parseFloat(match[2]) });
    }
  }

  return {
    path: points,
    embeddedElevation: hasElevation ? elevations : null,
  };
}
