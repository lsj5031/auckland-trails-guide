import React, { Suspense } from 'react';
import type { Trail, TrailSummary } from '../types';
import TrailListView from './TrailListView';

const TrailDetailView = React.lazy(() => import('./TrailDetailView'));

interface SidebarProps {
  summaries: TrailSummary[];
  activeTrailId: string | null;
  activeTrail: Trail | undefined;
  onTrailSelect: (id: string | null) => void;
  filterFamilyBiking: boolean;
  onFilterChange: (v: boolean) => void;
  searchQuery: string;
  onSearchChange: (v: string) => void;
  onPreloadMap?: () => void;
  onPreloadDetailView?: () => void;
}

export default function Sidebar({
  summaries,
  activeTrailId,
  activeTrail,
  onTrailSelect,
  filterFamilyBiking,
  onFilterChange,
  searchQuery,
  onSearchChange,
  onPreloadMap,
  onPreloadDetailView,
}: SidebarProps) {
  const summary = activeTrailId
    ? summaries.find((trail) => trail.id === activeTrailId)
    : undefined;

  if (summary) {
    if (!activeTrail) {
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
