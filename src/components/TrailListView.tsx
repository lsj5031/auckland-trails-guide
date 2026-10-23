import React, { useEffect, useId, useRef } from 'react';
import type { TrailSummary } from '../types';
import { Clock, Map as MapIcon, Bike, ArrowUpRight, Search, X, ChevronDown, Compass } from 'lucide-react';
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
  onOpenMap?: () => void;
}

const selectClassName = 'min-h-10 w-full min-w-0 appearance-none bg-transparent pr-5 text-[11.5px] font-medium text-midnight-ink focus:outline-none';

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
  onOpenMap,
}: TrailListViewProps) {
  const searchId = useId();
  const searchRef = useRef<HTMLInputElement>(null);

  // `/` jumps to search from anywhere on the page that is not already a form
  // field, matching the shortcut convention used by search-led sites.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-parchment-base transition-all">
      <p className="sr-only" role="status" aria-atomic="true">
        {hasFilters
          ? `${filteredTrails.length} ${filteredTrails.length === 1 ? 'trail' : 'trails'} match your filters.`
          : `${filteredTrails.length} trails in the guide.`}
      </p>

      <header className="relative shrink-0 overflow-hidden border-b border-subtle-ash bg-clean-canvas">
        <div className="topo pointer-events-none absolute inset-0 opacity-80" aria-hidden="true" />
        <div className="relative px-5 pb-5 pt-5 md:px-6 md:pb-6 md:pt-6">
          <div className="reveal flex items-center justify-between gap-4">
            <p className="flex items-center gap-2 font-mono text-[8.5px] uppercase tracking-[0.2em] text-charcoal-accent">
              <span className="h-1.5 w-1.5 rounded-full bg-sunset-orange" aria-hidden="true" />
              Tāmaki Makaurau · Aotearoa
            </p>
            <span className="font-mono text-[8px] uppercase tracking-[0.18em] text-charcoal-accent/70">
              Field guide · 01
            </span>
          </div>

          <h1 className="reveal reveal-1 mt-5 font-display text-[clamp(2.6rem,7vw,3.55rem)] font-normal leading-[0.92] tracking-[-0.035em] text-midnight-ink md:mt-6">
            Auckland Trail
            <span className="block italic text-charcoal-accent">Guide</span>
          </h1>

          <p className="reveal reveal-2 mt-4 max-w-[32ch] text-[13px] leading-[1.65] text-charcoal-accent">
            Interactive guide to ~1.5 hour walks.
          </p>

          <div className="reveal reveal-2 mt-4 flex items-center gap-3 font-mono text-[8.5px] uppercase tracking-[0.16em] text-charcoal-accent/80">
            <span>{summaries.length} routes</span>
            <span className="h-px w-7 bg-subtle-ash" aria-hidden="true" />
            <span>Curated · mapped</span>
          </div>

          <div className="reveal reveal-3 group relative mt-5">
            <label htmlFor={searchId} className="sr-only">Search trails</label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-accent/75" aria-hidden="true" />
            <input
              id={searchId}
              ref={searchRef}
              type="text"
              aria-keyshortcuts="/"
              placeholder="Search trails by name or description…"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className={cn(
                'h-11 w-full rounded-lg border border-subtle-ash bg-parchment-base/55 pl-10 pr-10',
                'text-[13px] leading-[1.5] text-midnight-ink',
                'placeholder:text-charcoal-accent/65',
                'transition-all duration-300',
                'hover:border-charcoal-accent/50 focus:border-charcoal-accent focus:bg-clean-canvas focus:outline-none focus:ring-4 focus:ring-charcoal-accent/10',
              )}
            />
            {searchQuery ? (
              <button
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-charcoal-accent/70 transition-colors hover:bg-pale-earth hover:text-midnight-ink"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-subtle-ash bg-clean-canvas px-1.5 py-0.5 font-mono text-[8px] text-charcoal-accent/70 transition-opacity duration-200 group-focus-within:opacity-0 md:block"
              >
                /
              </kbd>
            )}
          </div>

          <div className="reveal reveal-3 mt-4 grid grid-cols-3 gap-3">
            <label className="min-w-0">
              <span className="mb-1 block font-mono text-[8px] uppercase tracking-[0.16em] text-charcoal-accent/75">Duration</span>
              <span className="relative block border-b border-subtle-ash transition-colors focus-within:border-charcoal-accent">
                <select
                  aria-label="Maximum duration"
                  value={maxDuration}
                  onChange={(e) => onMaxDurationChange?.(e.target.value === 'all' ? 'all' : Number(e.target.value) as MaxDuration)}
                  className={selectClassName}
                >
                  <option value="all">Any length</option>
                  <option value="60">≤60 min</option>
                  <option value="90">≤90 min</option>
                  <option value="120">≤120 min</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-0.5 top-1/2 h-3 w-3 -translate-y-1/2 text-charcoal-accent/55" aria-hidden="true" />
              </span>
            </label>
            <label className="min-w-0">
              <span className="mb-1 block font-mono text-[8px] uppercase tracking-[0.16em] text-charcoal-accent/75">Difficulty</span>
              <span className="relative block border-b border-subtle-ash transition-colors focus-within:border-charcoal-accent">
                <select
                  aria-label="Difficulty"
                  value={difficulty}
                  onChange={(e) => onDifficultyChange?.(e.target.value as DifficultyFilter)}
                  className={selectClassName}
                >
                  <option value="all">All grades</option>
                  <option value="Easy">Easy</option>
                  <option value="Moderate">Moderate</option>
                  <option value="Hard">Hard</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-0.5 top-1/2 h-3 w-3 -translate-y-1/2 text-charcoal-accent/55" aria-hidden="true" />
              </span>
            </label>
            <label className="min-w-0">
              <span className="mb-1 block font-mono text-[8px] uppercase tracking-[0.16em] text-charcoal-accent/75">Sort</span>
              <span className="relative block border-b border-subtle-ash transition-colors focus-within:border-charcoal-accent">
                <select
                  aria-label="Sort by"
                  value={sort}
                  onChange={(e) => onSortChange?.(e.target.value as TrailSort)}
                  className={selectClassName}
                >
                  <option value="default">Guide order</option>
                  <option value="duration">Duration</option>
                  <option value="distance">Distance</option>
                  <option value="name">Name A–Z</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-0.5 top-1/2 h-3 w-3 -translate-y-1/2 text-charcoal-accent/55" aria-hidden="true" />
              </span>
            </label>
          </div>

          <div className="reveal reveal-4 mt-4 flex items-center justify-between gap-2">
            <button
              onClick={() => onFilterChange(!filterFamilyBiking)}
              aria-pressed={filterFamilyBiking}
              className={cn(
                'inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] transition-all duration-300',
                filterFamilyBiking
                  ? 'border-midnight-ink bg-midnight-ink text-clean-canvas shadow-sm'
                  : 'border-subtle-ash bg-transparent text-charcoal-accent hover:border-charcoal-accent hover:bg-clean-canvas',
              )}
            >
              <Bike className="h-3.5 w-3.5" aria-hidden="true" />
              Family Biking
            </button>
            {hasFilters && filteredTrails.length > 0 && (
              <button
                onClick={clearFilters}
                className="text-[10px] font-medium text-charcoal-accent underline decoration-charcoal-accent/30 underline-offset-4 transition-colors hover:text-sunset-orange hover:decoration-sunset-orange"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="scroll-area flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-subtle-ash/80 bg-parchment-base/90 px-5 py-2.5 backdrop-blur-md md:px-6">
          <span className="font-mono text-[8px] uppercase tracking-[0.2em] text-charcoal-accent">The trail index</span>
          <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-charcoal-accent/75">
            {String(filteredTrails.length).padStart(2, '0')} entries
          </span>
        </div>

        {filteredTrails.length === 0 ? (
          <div className="reveal px-6 py-16 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full border border-subtle-ash bg-clean-canvas text-charcoal-accent">
              <Bike className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="mt-5 font-display text-[22px] leading-[1.2] text-midnight-ink">
              No trails match your filters.
            </p>
            <p className="mx-auto mt-2 max-w-[30ch] text-[12.5px] leading-[1.6] text-charcoal-accent">
              Try a shorter walk, another grade, or clear the search to see the full index.
            </p>
            <button
              onClick={clearFilters}
              className="mt-5 inline-flex min-h-9 items-center rounded-full border border-charcoal-accent px-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-midnight-ink transition-colors hover:bg-midnight-ink hover:text-clean-canvas"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-subtle-ash/70 border-b border-subtle-ash/70">
            {filteredTrails.map((trail, index) => (
              <li key={trail.id} className="trail-row">
                <button
                  onClick={() => onTrailSelect(trail.id)}
                  onMouseEnter={() => { onPreloadMap?.(); onPreloadDetailView?.(); }}
                  onFocus={() => { onPreloadMap?.(); onPreloadDetailView?.(); }}
                  className="group flex w-full items-start gap-3.5 px-5 py-[18px] text-left transition-colors duration-300 hover:bg-clean-canvas focus-visible:bg-clean-canvas md:gap-4 md:px-6 md:py-5"
                >
                  <span className="w-5 shrink-0 pt-0.5 font-mono text-[9px] tabular-nums tracking-[0.06em] text-charcoal-accent/60 transition-colors duration-300 group-hover:text-sunset-orange">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-3">
                      <span className="font-display text-[20px] font-normal leading-[1.12] tracking-[-0.02em] text-midnight-ink md:text-[21px]">
                        {trail.name}
                      </span>
                      <span className="mt-0.5 grid h-6 w-6 shrink-0 -translate-x-1 place-items-center rounded-full border border-subtle-ash text-charcoal-accent opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:border-charcoal-accent group-hover:bg-charcoal-accent group-hover:text-clean-canvas group-hover:opacity-100">
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </span>
                    </span>
                    <span className="mt-1.5 line-clamp-2 text-[12px] leading-[1.6] text-charcoal-accent">
                      {trail.description}
                    </span>
                    <span className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 font-mono text-[8.5px] uppercase tracking-[0.1em] text-charcoal-accent/80">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        ~{trail.durationMinutes}m
                      </span>
                      <span className="h-2.5 w-px bg-subtle-ash" aria-hidden="true" />
                      <span className="inline-flex items-center gap-1">
                        <MapIcon className="h-3 w-3" aria-hidden="true" />
                        {trail.distanceKm} km
                      </span>
                      <span className="h-2.5 w-px bg-subtle-ash" aria-hidden="true" />
                      <span>{trail.difficulty}</span>
                      {trail.familyBiking && (
                        <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-muted-sage/60 px-2 py-1 text-[7.5px] tracking-[0.12em] text-charcoal-accent">
                          <Bike className="h-2.5 w-2.5" aria-hidden="true" />
                          Family bike
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer className="relative shrink-0 overflow-hidden border-t border-midnight-ink/10 bg-deep-plum px-5 py-4 text-clean-canvas md:px-6">
        <span className="absolute inset-x-0 top-0 h-px bg-sunset-orange/70" aria-hidden="true" />
        <div className="relative flex items-center justify-between gap-4">
          <div>
            <p className="text-[12px] font-medium tracking-[-0.005em]">
              {filteredTrails.length} {filteredTrails.length === 1 ? 'trail' : 'trails'} available
            </p>
            <p className="mt-1 font-mono text-[7.5px] uppercase tracking-[0.18em] text-clean-canvas/65">
              Auckland · New Zealand
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenMap && (
              <button
                type="button"
                onClick={onOpenMap}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-clean-canvas/25 px-3 text-[8px] font-semibold uppercase tracking-[0.12em] text-clean-canvas transition-colors hover:bg-clean-canvas/10 md:hidden"
              >
                <MapIcon className="h-3 w-3" aria-hidden="true" />
                Map
              </button>
            )}
            <div className="hidden h-9 w-9 place-items-center rounded-full border border-clean-canvas/20 text-clean-canvas/80 md:grid" aria-hidden="true">
              <Compass className="h-4 w-4" />
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
