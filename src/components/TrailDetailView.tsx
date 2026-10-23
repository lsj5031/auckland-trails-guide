import React, { useEffect, useRef } from 'react';
import type { Trail } from '../types';
import ElevationProfile from './ElevationProfile';
import { Bike, Navigation, ChevronLeft, ShieldCheck, AlertTriangle, ArrowUpRight, Map as MapIcon } from 'lucide-react';

interface TrailDetailViewProps {
  trail: Trail;
  onBack: () => void;
  onOpenMap?: () => void;
}

export default function TrailDetailView({ trail, onBack, onOpenMap }: TrailDetailViewProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const elevationCounts = new Map<number, number>();
  for (const point of trail.elevationProfile) {
    elevationCounts.set(point.elevation, (elevationCounts.get(point.elevation) ?? 0) + 1);
  }
  const flatProfile = trail.elevationProfile.length >= 2
    && Math.max(...elevationCounts.values()) >= trail.elevationProfile.length * 0.8;

  // Number only the sections that actually render, so a trail without access
  // notes starts at 01 instead of appearing to skip a section.
  let sectionIndex = 0;
  const nextSectionNumber = () => String(++sectionIndex).padStart(2, '0');

  // Move focus into the detail view when it mounts (e.g. after selecting a
  // trail from the map via keyboard) so screen-reader and keyboard users land
  // on the newly-opened content instead of losing focus to <body>.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div className="scroll-area h-full w-full overflow-y-auto bg-parchment-base text-midnight-ink">
      <div className="relative overflow-hidden border-b border-subtle-ash bg-clean-canvas">
        <div className="topo pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
        <div className="relative px-5 pb-6 pt-5 md:px-6 md:pb-7 md:pt-6">
          <div className="reveal flex items-center justify-between gap-3">
            <button
              onClick={onBack}
              className="group inline-flex min-h-9 items-center gap-2 text-charcoal-accent transition-colors hover:text-midnight-ink"
            >
              <span className="grid h-8 w-8 place-items-center rounded-full border border-subtle-ash bg-parchment-base/60 transition-all duration-300 group-hover:border-midnight-ink group-hover:bg-midnight-ink group-hover:text-clean-canvas">
                <ChevronLeft className="h-4 w-4 transition-transform duration-300 group-hover:-translate-x-0.5" aria-hidden="true" />
              </span>
              <span className="font-mono text-[9px] uppercase tracking-[0.16em]">Back to trails</span>
            </button>

            <div className="flex items-center gap-1.5">
              {trail.geometry && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-subtle-ash bg-parchment-base/60 px-2.5 py-1 font-mono text-[7.5px] uppercase tracking-[0.12em] text-charcoal-accent">
                  {trail.geometry.quality === 'verified' ? (
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  )}
                  {getGeometryLabel(trail.geometry)}
                </span>
              )}
              {onOpenMap && (
                <button
                  type="button"
                  onClick={onOpenMap}
                  aria-label="Open map"
                  className="grid h-8 w-8 place-items-center rounded-full border border-subtle-ash bg-parchment-base/60 text-charcoal-accent transition-colors hover:border-midnight-ink hover:bg-midnight-ink hover:text-clean-canvas md:hidden"
                >
                  <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="reveal reveal-1 mt-7 flex items-center gap-3 font-mono text-[8px] uppercase tracking-[0.2em] text-charcoal-accent/75">
            <span>Trail record</span>
            <span className="h-px w-6 bg-subtle-ash" aria-hidden="true" />
            <span>Auckland</span>
          </div>

          <h2
            ref={headingRef}
            tabIndex={-1}
            className="reveal reveal-1 mt-3 font-display text-[clamp(2.1rem,5.6vw,2.85rem)] font-normal leading-[1.02] tracking-[-0.032em] text-midnight-ink outline-none"
          >
            {trail.name}
          </h2>

          <p className="reveal reveal-2 mt-4 text-[13.5px] leading-[1.7] text-charcoal-accent">
            {trail.description}
          </p>

          <dl className="reveal reveal-3 mt-6 grid grid-cols-3 divide-x divide-subtle-ash border-y border-subtle-ash">
            <div className="pr-3">
              <dt className="font-mono text-[7.5px] uppercase tracking-[0.16em] text-charcoal-accent/75">Time on foot</dt>
              <dd className="mt-1.5 whitespace-nowrap font-display text-[19px] leading-none tracking-[-0.02em] text-midnight-ink md:text-[23px]">
                ~{trail.durationMinutes} mins
              </dd>
            </div>
            <div className="px-3">
              <dt className="font-mono text-[7.5px] uppercase tracking-[0.16em] text-charcoal-accent/75">Distance</dt>
              <dd className="mt-1.5 whitespace-nowrap font-display text-[19px] leading-none tracking-[-0.02em] text-midnight-ink md:text-[23px]">
                {trail.distanceKm} km
              </dd>
            </div>
            <div className="pl-3">
              <dt className="font-mono text-[7.5px] uppercase tracking-[0.16em] text-charcoal-accent/75">Grade</dt>
              <dd className="mt-1.5 font-display text-[19px] leading-none tracking-[-0.02em] text-midnight-ink md:text-[23px]">
                {trail.difficulty}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="px-5 pb-10 pt-7 md:px-6">
        {trail.access && (
          <section aria-labelledby="access-heading">
            <SectionHeading id="access-heading" number={nextSectionNumber()} title="Before you go" />
            <ul className="space-y-3">
              {trail.access.notes.map((note) => (
                <li key={note} className="flex gap-3 text-[13px] leading-[1.65] text-charcoal-accent">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-sunset-orange" aria-hidden="true" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
            <a
              href={trail.access.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="group mt-4 inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-midnight-ink underline decoration-charcoal-accent/30 underline-offset-4 transition-colors hover:text-sunset-orange hover:decoration-sunset-orange"
            >
              Official visitor information
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
            </a>
            <p className="mt-3 font-mono text-[8.5px] uppercase leading-[1.6] tracking-[0.08em] text-charcoal-accent/75">
              Advice checked <time dateTime={trail.access.checkedOn}>{trail.access.checkedOn}</time>.
              {' '}Conditions change — check the official page before travelling.
            </p>
          </section>
        )}

        {trail.familyBiking && (
          <aside className="relative mt-8 overflow-hidden rounded-xl bg-deep-plum p-5 text-clean-canvas">
            <div className="topo pointer-events-none absolute inset-0 opacity-40" aria-hidden="true" />
            <div className="relative flex items-start gap-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunset-orange text-midnight-ink" aria-hidden="true">
                <Bike className="h-5 w-5" />
              </span>
              <div>
                <p className="font-mono text-[7.5px] uppercase tracking-[0.18em] text-clean-canvas/65">Family friendly</p>
                <h4 className="mt-1 font-display text-[21px] font-normal leading-[1.2] tracking-[-0.015em]">
                  Great for Family Biking
                </h4>
                <p className="mt-1.5 text-[12.5px] leading-[1.6] text-clean-canvas/70">
                  This trail profile is optimal for kids and family bike rides.
                </p>
              </div>
            </div>
          </aside>
        )}

        <section className="mt-8 border-t border-subtle-ash pt-6" aria-labelledby="start-heading">
          <SectionHeading id="start-heading" number={nextSectionNumber()} title="Suggested Start / Access" />
          <div className="rounded-xl border border-subtle-ash bg-clean-canvas p-5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-pale-earth text-charcoal-accent" aria-hidden="true">
                <Navigation className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <h4 className="font-display text-[20px] font-normal leading-[1.2] tracking-[-0.015em] text-midnight-ink">
                  {trail.parking.name}
                </h4>
                <p className="mt-2 text-[12.5px] leading-[1.65] text-charcoal-accent">
                  {trail.parking.description}
                </p>
              </div>
            </div>

            {trail.geometry?.source === 'council' && (
              <p className="mt-3 text-[10.5px] leading-[1.5] text-charcoal-accent/75">
                From Auckland Council suggested start data. Check nearby signs for current parking rules.
              </p>
            )}

            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${trail.parking.coordinate.lat},${trail.parking.coordinate.lng}`}
              target="_blank"
              rel="noreferrer"
              className="group mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-midnight-ink px-5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-clean-canvas transition-all duration-300 hover:bg-sunset-orange hover:text-midnight-ink"
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
              Directions to start
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
            </a>

            {trail.geometry?.source === 'council' && trail.geometry.quality === 'partial' && trail.geometry.notes && (
              <p className="mt-3 text-[10.5px] leading-[1.5] text-charcoal-accent/75">
                {trail.geometry.notes}
              </p>
            )}
          </div>
        </section>

        <section className="mt-8 border-t border-subtle-ash pt-6" aria-labelledby="elevation-heading">
          <SectionHeading id="elevation-heading" number={nextSectionNumber()} title="Elevation" />
          <ElevationProfile data={trail.elevationProfile} />
          {flatProfile && (
            <p className="mt-3 text-[11px] leading-[1.55] text-charcoal-accent/80">
              This elevation source shows little variation along the route. A flat profile does not confirm step-free access or gentle gradients.
            </p>
          )}
          {trail.elevationSource && (
            <p className="mt-2 font-mono text-[8px] uppercase leading-[1.6] tracking-[0.08em] text-charcoal-accent/65">
              Heights are approximate. {trail.elevationSource.description}
            </p>
          )}
        </section>

        {trail.geometry && (
          <section aria-label="Route information" className="mt-8 border-t border-subtle-ash pt-5 text-[10px] leading-[1.6] text-charcoal-accent/75">
            {trail.geometry.sourceUrl && /^https?:\/\//.test(trail.geometry.sourceUrl) && (
              <a
                href={trail.geometry.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-midnight-ink underline decoration-charcoal-accent/30 underline-offset-4 transition-colors hover:text-sunset-orange hover:decoration-sunset-orange"
              >
                Route geometry source
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
            {trail.geometry.reviewedOn && (
              <p className="mt-2 font-mono text-[8px] uppercase tracking-[0.08em]">
                Geometry reviewed <time dateTime={trail.geometry.reviewedOn}>{trail.geometry.reviewedOn}</time>. This is not a current track status check.
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function SectionHeading({ id, number, title }: { id: string; number: string; title: string }) {
  return (
    <div className="mb-4 flex items-baseline gap-3">
      <span className="font-mono text-[8px] tabular-nums tracking-[0.08em] text-sunset-orange">{number}</span>
      <h3 id={id} className="font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-charcoal-accent">
        {title}
      </h3>
      <span className="h-px flex-1 bg-subtle-ash" aria-hidden="true" />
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
