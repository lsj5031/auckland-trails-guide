import React, { useId } from 'react';
import type { TrailSummary } from '../types';
import { Clock, Map as MapIcon, Bike, ArrowRight, Search, X } from 'lucide-react';
import { cn } from '../utils';
import { filterAndSortTrails } from '../trail-filters';
import type { DifficultyFilter, MaxDuration, TrailSort } from '../trail-filters';

interface TrailListViewProps {
  summaries: TrailSummary[];
  onTrailSelect: (id: string) => void;
  filterFamilyBiking: boolean;
  onFilterChange: (v: boolean) => void;
  searchQuery: string;
  onSearchChange: (v: string) => void;
  maxDuration?: MaxDuration;
  onMaxDurationChange?: (v: MaxDuration) => void;
  difficulty?: DifficultyFilter;
  onDifficultyChange?: (v: DifficultyFilter) => void;
  sort?: TrailSort;
  onSortChange?: (v: TrailSort) => void;
  onClearFilters?: () => void;
  onPreloadMap?: () => void;
  onPreloadDetailView?: () => void;
}

export default function TrailListView({
  summaries,
  onTrailSelect,
  filterFamilyBiking,
  onFilterChange,
  searchQuery,
  onSearchChange,
  maxDuration = 'all',
  onMaxDurationChange,
  difficulty = 'all',
  onDifficultyChange,
  sort = 'default',
  onSortChange,
  onClearFilters,
  onPreloadMap,
  onPreloadDetailView,
}: TrailListViewProps) {
  const searchId = useId();

  const filteredTrails = filterAndSortTrails(summaries, {
    familyBiking: filterFamilyBiking, query: searchQuery, maxDuration, difficulty, sort,
  });
  const hasFilters = filterFamilyBiking || searchQuery || maxDuration !== 'all' || difficulty !== 'all' || sort !== 'default';
  const clearFilters = () => {
    if (onClearFilters) { onClearFilters(); return; }
    onFilterChange(false);
    onSearchChange('');
    onMaxDurationChange?.('all');
    onDifficultyChange?.('all');
    onSortChange?.('default');
  };
  const selectClassName = 'w-full min-w-0 min-h-11 rounded border border-charcoal-accent bg-parchment-base px-1 py-1.5 text-[12px] text-midnight-ink focus:outline-none focus:ring-2 focus:ring-charcoal-accent';

  return (
    <div className="w-full h-full overflow-y-auto md:overflow-hidden bg-parchment-base border-r border-subtle-ash flex flex-col transition-all">
      <div className="shrink-0 p-4 md:p-6 border-b border-subtle-ash bg-clean-canvas">
        <h1 className="text-[30px] font-bold text-midnight-ink leading-[1.15] tracking-[-0.017em]">
          Auckland Trail<span className="md:block"> Guide</span>
        </h1>
        <p className="text-[14px] text-midnight-ink opacity-80 mt-1 leading-[1.71]">
          Interactive guide to ~1.5 hour walks.
        </p>

        <div className="mt-4 relative">
          <label htmlFor={searchId} className="sr-only">Search trails</label>
          <input
            id={searchId}
            type="text"
            placeholder="Search trails by name or description…"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className={cn(
              'w-full bg-parchment-base text-midnight-ink text-[14px] leading-[1.5]',
              'px-[34px] py-[8px] border border-charcoal-accent rounded-full',
              'placeholder:text-charcoal-accent placeholder:opacity-60',
              'focus:outline-none focus:ring-2 focus:ring-charcoal-accent focus:ring-offset-1',
              'transition-all',
            )}
          />
          <Search className="absolute left-[10px] top-1/2 -translate-y-1/2 w-4 h-4 text-charcoal-accent opacity-60 pointer-events-none" />
          {searchQuery && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-[10px] top-1/2 -translate-y-1/2 p-0.5 text-charcoal-accent hover:text-midnight-ink transition-colors"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <label className="min-w-0 text-[12px] text-midnight-ink">
            Max duration
            <select aria-label="Maximum duration" value={maxDuration} onChange={(e) => onMaxDurationChange?.(e.target.value === 'all' ? 'all' : Number(e.target.value) as MaxDuration)} className={selectClassName}>
              <option value="all">All durations</option>
              <option value="60">≤60 min</option>
              <option value="90">≤90 min</option>
              <option value="120">≤120 min</option>
            </select>
          </label>
          <label className="min-w-0 text-[12px] text-midnight-ink">
            Difficulty
            <select value={difficulty} onChange={(e) => onDifficultyChange?.(e.target.value as DifficultyFilter)} className={selectClassName}>
              <option value="all">All levels</option>
              <option value="Easy">Easy</option>
              <option value="Moderate">Moderate</option>
              <option value="Hard">Hard</option>
            </select>
          </label>
          <label className="min-w-0 text-[12px] text-midnight-ink">
            Sort by
            <select value={sort} onChange={(e) => onSortChange?.(e.target.value as TrailSort)} className={selectClassName}>
              <option value="default">Guide order</option>
              <option value="duration">Duration</option>
              <option value="distance">Distance</option>
              <option value="name">Name A–Z</option>
            </select>
          </label>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            onClick={() => onFilterChange(!filterFamilyBiking)}
            aria-pressed={filterFamilyBiking}
            className={cn(
              'flex justify-center items-center px-[14px] py-[4px] text-[16px] leading-[1.5] transition-all border',
              filterFamilyBiking
                ? 'bg-muted-sage border-midnight-ink text-midnight-ink rounded-full'
                : 'bg-transparent border-charcoal-accent text-midnight-ink hover:bg-subtle-ash/50 rounded-full',
            )}
          >
            <Bike className="w-4 h-4 mr-2" />
            Family Biking
          </button>
          {hasFilters && filteredTrails.length > 0 && (
            <button onClick={clearFilters} className="text-[12px] text-midnight-ink underline underline-offset-2">Clear filters</button>
          )}
        </div>
      </div>

      <div className="shrink-0 md:shrink md:flex-1 md:overflow-y-auto p-4 space-y-3">
        {filteredTrails.length === 0 ? (
          <div className="text-center py-12 px-4">
            <Bike className="w-12 h-12 text-charcoal-accent mx-auto mb-3 opacity-50" />
            <p className="text-midnight-ink text-[14px] opacity-80">
              No trails match your current filters.
            </p>
            <button
              onClick={clearFilters}
              className="text-midnight-ink font-bold text-[14px] mt-2 hover:underline opacity-80"
            >
              Clear filters
            </button>
          </div>
        ) : (
          filteredTrails.map((trail) => (
            <button
              key={trail.id}
              onClick={() => onTrailSelect(trail.id)}
              onMouseEnter={() => { onPreloadMap?.(); onPreloadDetailView?.(); }}
              onFocus={() => { onPreloadMap?.(); onPreloadDetailView?.(); }}
              className="w-full text-left bg-clean-canvas p-4 border border-subtle-ash rounded-[4px] opacity-100 hover:border-charcoal-accent transition-all group flex flex-col focus:outline-none focus:ring-2 focus:ring-charcoal-accent focus:ring-offset-2"
            >
              <div className="flex justify-between items-start w-full mb-1">
                <h3 className="font-bold text-midnight-ink text-[18px] leading-[1.33] tracking-[-0.014em] group-hover:underline transition-all">
                  {trail.name}
                </h3>
                {trail.familyBiking ? (
                  <span className="text-[10px] bg-goldenrod-pop text-midnight-ink px-2 py-0.5 rounded-[4px] font-bold uppercase tracking-wider flex-shrink-0 ml-2">
                    Family Bike
                  </span>
                ) : (
                  <span className="text-[10px] bg-subtle-ash text-midnight-ink px-2 py-0.5 rounded-[4px] font-bold uppercase tracking-wider flex-shrink-0 ml-2">
                    Walking Only
                  </span>
                )}
              </div>

              <p className="text-[14px] text-midnight-ink leading-[1.71] mb-3 truncate w-full pr-4 opacity-80">
                {trail.description}
              </p>

              <div className="flex items-center space-x-3 text-[12px] leading-[1.71] text-midnight-ink w-full opacity-80">
                <span className="flex items-center">
                  <Clock className="w-3 h-3 mr-1" />
                  ~{trail.durationMinutes}m
                </span>
                <span className="flex items-center">
                  <MapIcon className="w-3 h-3 mr-1" />
                  {trail.distanceKm}km
                </span>
                <ArrowRight className="w-4 h-4 text-charcoal-accent opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all ml-auto" />
              </div>
            </button>
          ))
        )}
      </div>
      <div className="shrink-0 p-4 md:p-6 bg-deep-plum border-t border-subtle-ash mt-auto text-midnight-ink">
        <div className="text-[12px] font-bold leading-[1.5]">
          <span>
            {filteredTrails.length} {filteredTrails.length === 1 ? 'trail' : 'trails'} available
          </span>
        </div>
      </div>
    </div>
  );
}
