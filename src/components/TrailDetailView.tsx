import React, { useEffect, useRef } from 'react';
import type { Trail } from '../types';
import ElevationProfile from './ElevationProfile';
import { Clock, Map as MapIcon, Bike, Navigation, ChevronLeft, ShieldCheck, AlertTriangle } from 'lucide-react';

interface TrailDetailViewProps {
  trail: Trail;
  onBack: () => void;
}

export default function TrailDetailView({ trail, onBack }: TrailDetailViewProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const elevationCounts = new Map<number, number>();
  for (const point of trail.elevationProfile) {
    elevationCounts.set(point.elevation, (elevationCounts.get(point.elevation) ?? 0) + 1);
  }
  const flatProfile = trail.elevationProfile.length >= 2
    && Math.max(...elevationCounts.values()) >= trail.elevationProfile.length * 0.8;

  // Move focus into the detail view when it mounts (e.g. after selecting a
  // trail from the map via keyboard) so screen-reader and keyboard users land
  // on the newly-opened content instead of losing focus to <body>.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div className="w-full h-full overflow-y-auto bg-parchment-base text-midnight-ink border-r border-subtle-ash">
      <div className="p-6 border-b border-subtle-ash bg-clean-canvas text-midnight-ink">
        <button
          onClick={onBack}
          className="flex items-center text-sm text-charcoal-accent hover:text-midnight-ink transition-colors mb-4 group"
        >
          <ChevronLeft className="w-4 h-4 mr-1 group-hover:-translate-x-1 transition-transform" />
          Back to trails
        </button>

        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-[30px] leading-[1.15] tracking-[-0.017em] font-bold text-midnight-ink mb-2 outline-none"
        >
          {trail.name}
        </h2>

        <div className="flex flex-wrap gap-2 mb-4">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[4px] text-[10px] font-bold uppercase tracking-wider bg-pale-earth text-midnight-ink border border-subtle-ash">
            {trail.difficulty}
          </span>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[4px] text-[10px] font-bold uppercase tracking-wider bg-parchment-base text-midnight-ink border border-subtle-ash">
            <Clock className="w-3 h-3 mr-1" />
            ~{trail.durationMinutes} mins
          </span>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[4px] text-[10px] font-bold uppercase tracking-wider bg-parchment-base text-midnight-ink border border-subtle-ash">
            <MapIcon className="w-3 h-3 mr-1" />
            {trail.distanceKm} km
          </span>
          {trail.geometry && (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-[4px] text-[10px] font-bold uppercase tracking-wider bg-parchment-base text-midnight-ink border border-subtle-ash">
              {trail.geometry.quality === 'verified' ? (
                <ShieldCheck className="w-3 h-3 mr-1" />
              ) : (
                <AlertTriangle className="w-3 h-3 mr-1" />
              )}
              {getGeometryLabel(trail.geometry)}
            </span>
          )}
        </div>

        <p className="text-midnight-ink text-[16px] leading-[1.5] tracking-[-0.006em]">
          {trail.description}
        </p>
      </div>

      <div className="p-6 space-y-6">
        {trail.access && (
          <section aria-labelledby="access-heading" className="rounded-[4px] border border-subtle-ash bg-clean-canvas p-4">
            <h3 id="access-heading" className="text-[18px] font-bold mb-3">Before you go</h3>
            <ul className="list-disc pl-5 space-y-2 text-[14px] leading-[1.71]">
              {trail.access.notes.map((note) => <li key={note}>{note}</li>)}
            </ul>
            <a href={trail.access.sourceUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-bold underline">
              Official visitor information
            </a>
            <p className="mt-2 text-xs leading-[1.5] text-charcoal-accent">
              Advice checked <time dateTime={trail.access.checkedOn}>{trail.access.checkedOn}</time>.
              {' '}Conditions can change; check the official page before travelling.
            </p>
          </section>
        )}
        {trail.familyBiking && (
          <div className="bg-clean-canvas rounded-[4px] p-4 flex items-start border border-subtle-ash">
            <div className="bg-goldenrod-pop p-2 rounded-[4px] mr-3 text-midnight-ink shrink-0">
              <Bike className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-[16px] font-bold text-midnight-ink leading-[1.5]">
                Great for Family Biking
              </h4>
              <p className="text-[14px] text-midnight-ink mt-1 opacity-80 leading-[1.71]">
                This trail profile is optimal for kids and family bike rides.
              </p>
            </div>
          </div>
        )}

        <div>
          <h3 className="text-[18px] font-bold text-midnight-ink leading-[1.33] tracking-[-0.014em] flex items-center mb-3">
            <Navigation className="w-4 h-4 mr-2" />
            Suggested Start / Access
          </h3>
          <div className="bg-clean-canvas rounded-[4px] p-4 border border-subtle-ash">
            <h4 className="font-bold text-midnight-ink text-[16px] leading-[1.5] tracking-[-0.006em]">
              {trail.parking.name}
            </h4>
            <p className="text-[14px] text-midnight-ink opacity-80 mt-2 leading-[1.71]">
              {trail.parking.description}
            </p>
            {trail.geometry?.source === 'council' && (
              <p className="text-[12px] text-midnight-ink opacity-65 mt-2 leading-[1.5]">
                From Auckland Council suggested start data. Check nearby signs for current parking rules.
              </p>
            )}
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${trail.parking.coordinate.lat},${trail.parking.coordinate.lng}`}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center px-4 py-1.5 text-[14px] leading-[1.71] font-bold bg-sunset-orange text-midnight-ink hover:opacity-90 transition-opacity rounded-full border border-charcoal-accent/20"
            >
              <Navigation className="w-3 h-3 mr-2" />
              Directions to start
            </a>
            {trail.geometry?.source === 'council' && trail.geometry.quality === 'partial' && trail.geometry.notes && (
              <p className="text-[12px] text-midnight-ink opacity-65 mt-3 leading-[1.5]">
                {trail.geometry.notes}
              </p>
            )}
          </div>
        </div>

        <div>
          <ElevationProfile data={trail.elevationProfile} />
          {flatProfile && (
            <p className="mt-3 text-sm leading-[1.5] text-charcoal-accent">
              This elevation source shows little variation along the route. A flat profile does not confirm step-free access or gentle gradients.
            </p>
          )}
          {trail.elevationSource && (
            <p className="mt-2 text-xs leading-[1.5] text-charcoal-accent">
              Heights are approximate. {trail.elevationSource.description}
            </p>
          )}
        </div>
        {trail.geometry && (
          <section aria-label="Route information" className="border-t border-subtle-ash pt-4 text-xs leading-[1.5] text-charcoal-accent">
            {trail.geometry.sourceUrl && /^https?:\/\//.test(trail.geometry.sourceUrl) && (
              <a href={trail.geometry.sourceUrl} target="_blank" rel="noreferrer" className="text-sm font-bold underline">Route geometry source</a>
            )}
            {trail.geometry.reviewedOn && (
              <p className="mt-2">Geometry reviewed <time dateTime={trail.geometry.reviewedOn}>{trail.geometry.reviewedOn}</time>. This is not a current track status check.</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function getGeometryLabel(geometry: NonNullable<Trail['geometry']>) {
  if (geometry.source === 'council' && geometry.quality === 'verified') {
    return 'Council route';
  }

  if (geometry.source === 'council' && geometry.quality === 'partial') {
    return 'Council line';
  }

  if (geometry.source === 'osm' && geometry.quality === 'verified') {
    return 'OSM match';
  }

  switch (geometry.quality) {
    case 'verified':
      return 'Route reviewed';
    case 'partial':
      return 'Partial route';
    case 'manual-review-needed':
      return 'Needs review';
  }
}
