import React, { Suspense } from 'react';
import type { Trail, TrailSummary } from '../types';
import TrailListView from './TrailListView';
import type { DifficultyFilter, MaxDuration, TrailSort } from '../trail-filters';

const TrailDetailView = React.lazy(() => import('./TrailDetailView'));

interface SidebarProps {
  summaries: TrailSummary[];
  activeTrailId: string | null;
  activeTrail: Trail | undefined;
  trailError?: string;
  onRetryTrail: () => void;
  onTrailSelect: (id: string | null) => void;
  filterFamilyBiking: boolean;
  onFilterChange: (v: boolean) => void;
  searchQuery: string;
  onSearchChange: (v: string) => void;
  maxDuration: MaxDuration;
  onMaxDurationChange: (v: MaxDuration) => void;
  difficulty: DifficultyFilter;
  onDifficultyChange: (v: DifficultyFilter) => void;
  sort: TrailSort;
  onSortChange: (v: TrailSort) => void;
  onClearFilters: () => void;
  onPreloadMap?: () => void;
  onPreloadDetailView?: () => void;
  onOpenMap?: () => void;
}

export default function Sidebar({
  summaries,
  activeTrailId,
  activeTrail,
  trailError,
  onRetryTrail,
  onTrailSelect,
  filterFamilyBiking,
  onFilterChange,
  searchQuery,
  onSearchChange,
  maxDuration,
  onMaxDurationChange,
  difficulty,
  onDifficultyChange,
  sort,
  onSortChange,
  onClearFilters,
  onPreloadMap,
  onPreloadDetailView,
  onOpenMap,
}: SidebarProps) {
  const summary = activeTrailId
    ? summaries.find((trail) => trail.id === activeTrailId)
    : undefined;

  if (summary) {
    if (!activeTrail) {
      if (trailError) {
        return (
          <div className="relative flex h-full w-full flex-col justify-center overflow-hidden bg-parchment-base px-7 text-midnight-ink">
            <div className="topo pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
            <div className="reveal relative">
              <button onClick={() => onTrailSelect(null)} className="mb-6 font-mono text-[9px] uppercase tracking-[0.16em] text-charcoal-accent transition-colors hover:text-midnight-ink">
                Back to trails
              </button>
              <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-sunset-orange">Record unavailable</p>
              <h2 className="mt-3 font-display text-[clamp(2rem,5vw,2.7rem)] font-normal leading-[1.02] tracking-[-0.03em]">
                Unable to load {summary.name}
              </h2>
              <p role="alert" className="mt-4 text-[12.5px] leading-[1.65] text-charcoal-accent">{trailError}</p>
              <button onClick={onRetryTrail} className="mt-6 inline-flex min-h-10 items-center rounded-full bg-sunset-orange px-5 text-[10px] font-semibold uppercase tracking-[0.12em] text-midnight-ink transition-transform hover:-translate-y-0.5 active:translate-y-0">
                Retry
              </button>
            </div>
          </div>
        );
      }
      // The list metadata has loaded but the selected trail's geometry hasn't.
      return <DetailViewFallback />;
    }
    return (
      <Suspense fallback={<DetailViewFallback />}>
        <TrailDetailView trail={activeTrail} onBack={() => onTrailSelect(null)} onOpenMap={onOpenMap} />
      </Suspense>
    );
  }

  return (
    <TrailListView
      summaries={summaries}
      onTrailSelect={onTrailSelect}
      filterFamilyBiking={filterFamilyBiking}
      onFilterChange={onFilterChange}
      searchQuery={searchQuery}
      onSearchChange={onSearchChange}
      maxDuration={maxDuration}
      onMaxDurationChange={onMaxDurationChange}
      difficulty={difficulty}
      onDifficultyChange={onDifficultyChange}
      sort={sort}
      onSortChange={onSortChange}
      onClearFilters={onClearFilters}
      onPreloadMap={onPreloadMap}
      onPreloadDetailView={onPreloadDetailView}
      onOpenMap={onOpenMap}
    />
  );
}

function DetailViewFallback() {
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-parchment-base">
      <div className="topo pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
      <div className="relative flex items-center gap-2 font-mono text-[8px] uppercase tracking-[0.18em] text-charcoal-accent">
        <div className="h-1.5 w-1.5 animate-pulse rounded-full bg-sunset-orange" />
        <span>Loading trail…</span>
      </div>
    </div>
  );
}
