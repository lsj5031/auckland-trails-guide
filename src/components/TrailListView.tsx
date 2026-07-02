import React, { useId } from 'react';
import type { Trail } from '../types';
import { Clock, Map as MapIcon, Bike, ArrowRight, Search, X } from 'lucide-react';
import { cn } from '../utils';

interface TrailListViewProps {
  trails: Trail[];
  activeTrailId: string | null;
  onTrailSelect: (id: string) => void;
  filterFamilyBiking: boolean;
  onFilterChange: (v: boolean) => void;
  searchQuery: string;
  onSearchChange: (v: string) => void;
  onPreloadMap?: () => void;
  onPreloadDetailView?: () => void;
}

export default function TrailListView({
  trails,
  activeTrailId: _activeTrailId,
  onTrailSelect,
  filterFamilyBiking,
  onFilterChange,
  searchQuery,
  onSearchChange,
  onPreloadMap,
  onPreloadDetailView,
}: TrailListViewProps) {
  const searchId = useId();

  const query = searchQuery.toLowerCase().trim();

  const filteredTrails = trails.filter((trail) => {
    if (filterFamilyBiking && !trail.familyBiking) return false;
    if (query) {
      const haystack = (trail.name + ' ' + trail.description).toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  return (
    <div className="w-full h-full bg-parchment-base border-r border-subtle-ash flex flex-col transition-all">
      <div className="p-6 border-b border-subtle-ash bg-clean-canvas">
        <h1 className="text-[30px] font-bold text-midnight-ink leading-[1.15] tracking-[-0.017em]">
          Auckland Trail<br />
          Guide
        </h1>
        <p className="text-[14px] text-midnight-ink opacity-80 mt-1 leading-[1.71]">
          Interactive guide to ~1.5 hour walks.
        </p>

        <div className="mt-4 relative">
          <label htmlFor={searchId} className="sr-only">Search trails</label>
          <input
            id={searchId}
            type="text"
            placeholder="Search trails by name or region…"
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

        <div className="mt-4 flex items-center">
          <button
            onClick={() => onFilterChange(!filterFamilyBiking)}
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
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {filteredTrails.length === 0 ? (
          <div className="text-center py-12 px-4">
            <Bike className="w-12 h-12 text-charcoal-accent mx-auto mb-3 opacity-50" />
            <p className="text-midnight-ink text-[14px] opacity-80">
              No trails match your current filters.
            </p>
            <button
              onClick={() => onFilterChange(false)}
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
      <div className="p-6 bg-deep-plum border-t border-subtle-ash mt-auto text-midnight-ink">
        <div className="text-[12px] font-bold leading-[1.5]">
          <span>
            {filteredTrails.length} {filteredTrails.length === 1 ? 'trail' : 'trails'} available
          </span>
        </div>
      </div>
    </div>
  );
}
