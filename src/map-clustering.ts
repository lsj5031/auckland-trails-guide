export interface MapPoint<T> {
  item: T;
  /** Screen-space position in pixels. */
  x: number;
  y: number;
  lng: number;
  lat: number;
}

export interface MapCluster<T> {
  items: MapPoint<T>[];
  x: number;
  y: number;
  lng: number;
  lat: number;
}

/**
 * Group nearby trailheads in screen space so the overview map stays legible.
 * Clusters are greedy and centroid-based: a point joins the nearest cluster
 * whose last centroid is within `radius` pixels. The same input order always
 * produces the same clusters, which keeps marker positions stable between
 * renders.
 */
export function clusterMapPoints<T>(points: MapPoint<T>[], radius = 44): MapCluster<T>[] {
  const clusters: MapCluster<T>[] = [];

  for (const point of points) {
    let closest: MapCluster<T> | undefined;
    let closestDistance = radius;

    for (const cluster of clusters) {
      const distance = Math.hypot(cluster.x - point.x, cluster.y - point.y);
      if (distance <= closestDistance) {
        closest = cluster;
        closestDistance = distance;
      }
    }

    if (!closest) {
      clusters.push({
        items: [point],
        x: point.x,
        y: point.y,
        lng: point.lng,
        lat: point.lat,
      });
      continue;
    }

    closest.items.push(point);
    const count = closest.items.length;
    closest.x = closest.items.reduce((sum, item) => sum + item.x, 0) / count;
    closest.y = closest.items.reduce((sum, item) => sum + item.y, 0) / count;
    closest.lng = closest.items.reduce((sum, item) => sum + item.lng, 0) / count;
    closest.lat = closest.items.reduce((sum, item) => sum + item.lat, 0) / count;
  }

  return clusters;
}
