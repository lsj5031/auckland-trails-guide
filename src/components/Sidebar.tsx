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
}: SidebarProps) {
  const summary = activeTrailId
    ? summaries.find((trail) => trail.id === activeTrailId)
    : undefined;

  if (summary) {
    if (!activeTrail) {
      if (trailError) {
        return (
          <div className="h-full w-full bg-parchment-base text-midnight-ink p-6 border-r border-subtle-ash">
            <button onClick={() => onTrailSelect(null)} className="text-sm text-charcoal-accent hover:text-midnight-ink mb-4">
              Back to trails
            </button>
            <h2 className="text-2xl font-bold mb-2">Unable to load {summary.name}</h2>
            <p role="alert" className="text-sm leading-relaxed mb-4">{trailError}</p>
            <button onClick={onRetryTrail} className="px-4 py-1.5 text-sm font-bold bg-sunset-orange rounded-full border border-charcoal-accent/20 hover:opacity-90">
              Retry
            </button>
          </div>
        );
      }
      // The list metadata has loaded but the selected trail's geometry hasn't.
      return <DetailViewFallback />;
    }
    return (
      <Suspense fallback={<DetailViewFallback />}>
        <TrailDetailView trail={activeTrail} onBack={() => onTrailSelect(null)} />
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
    />
  );
}

function DetailViewFallback() {
  return (
    <div className="flex items-center justify-center h-full w-full bg-parchment-base">
      <div className="flex items-center gap-2 text-sm text-stone-400">
        <div className="h-1.5 w-1.5 rounded-full bg-stone-300 animate-pulse" />
        <span>Loading trail…</span>
      </div>
    </div>
  );
}
