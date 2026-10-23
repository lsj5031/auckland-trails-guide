import { describe, expect, it } from 'vitest';
import { clusterMapPoints } from './map-clustering';
import type { MapPoint } from './map-clustering';

function point(id: string, x: number, y: number, lng = x / 100, lat = y / 100): MapPoint<string> {
  return { item: id, x, y, lng, lat };
}

describe('clusterMapPoints', () => {
  it('returns no clusters for no points', () => {
    expect(clusterMapPoints([])).toEqual([]);
  });

  it('keeps points outside the radius separate', () => {
    const clusters = clusterMapPoints([point('a', 0, 0), point('b', 100, 0)]);
    expect(clusters).toHaveLength(2);
    expect(clusters.map((cluster) => cluster.items.map((item) => item.item))).toEqual([['a'], ['b']]);
  });

  it('groups nearby points and averages their position', () => {
    const clusters = clusterMapPoints([
      point('a', 0, 0, 174.7, -36.8),
      point('b', 20, 30, 174.9, -36.9),
    ]);

    expect(clusters).toHaveLength(1);
    expect(clusters[0].items.map((item) => item.item)).toEqual(['a', 'b']);
    expect(clusters[0].x).toBe(10);
    expect(clusters[0].y).toBe(15);
    expect(clusters[0].lng).toBeCloseTo(174.8);
    expect(clusters[0].lat).toBeCloseTo(-36.85);
  });

  it('uses the nearest cluster when several are in range', () => {
    const clusters = clusterMapPoints([
      point('a', 0, 0),
      point('b', 60, 0),
      point('c', 40, 0),
    ]);

    expect(clusters).toHaveLength(2);
    expect(clusters[0].items.map((item) => item.item)).toEqual(['a']);
    expect(clusters[1].items.map((item) => item.item)).toEqual(['b', 'c']);
  });

  it('accepts a custom clustering radius', () => {
    const points = [point('a', 0, 0), point('b', 30, 0)];
    expect(clusterMapPoints(points, 10)).toHaveLength(2);
    expect(clusterMapPoints(points, 40)).toHaveLength(1);
  });

  it('preserves items and includes every point exactly once', () => {
    const points = [point('a', 0, 0), point('b', 10, 0), point('c', 500, 500), point('d', 510, 500)];
    const clusters = clusterMapPoints(points);
    const items = clusters.flatMap((cluster) => cluster.items.map((item) => item.item)).sort();
    expect(items).toEqual(['a', 'b', 'c', 'd']);
  });
});
