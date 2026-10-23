import React, { useState, Suspense, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { getTrailById, loadTrailSummaries } from './trail-repository';
import type { Trail, TrailSummary } from './types';
import Sidebar from './components/Sidebar';
import ErrorBoundary from './components/ErrorBoundary';
import { hashFor, parseHash } from './route';
import type { RouteState } from './route';
import { scheduleWhenIdle } from './utils';
import { filterAndSortTrails } from './trail-filters';
import type { DifficultyFilter, MaxDuration, TrailSort } from './trail-filters';

const loadMap = () => import('./components/Map');
const TrailMap = React.lazy(loadMap);
const loadDetailView = () => import('./components/TrailDetailView');
const loadRouteAuditView = () => import('./components/RouteAuditView');
const RouteAuditView = React.lazy(loadRouteAuditView);

export default function App() {
  const preloadMap = React.useCallback(() => { loadMap(); }, []);
  const preloadDetailView = React.useCallback(() => { loadDetailView(); }, []);
  const [route, setRoute] = useState<RouteState>(() => parseHash(window.location.hash));
  const activeTrailId = route.trailId;
  const filterFamilyBiking = route.familyBiking;
  const searchQuery = route.query;
  const maxDuration = route.maxDuration ?? 'all';
  const difficulty = route.difficulty ?? 'all';
  const sort = route.sort ?? 'default';
  const [summaries, setSummaries] = useState<TrailSummary[] | null>(null);
  const [trailsById, setTrailsById] = useState<Record<string, Trail | undefined>>({});
  const [summariesError, setSummariesError] = useState(false);
  const [trailErrors, setTrailErrors] = useState<Record<string, string | undefined>>({});
  const [summariesAttempt, setSummariesAttempt] = useState(0);
  const [trailAttempt, setTrailAttempt] = useState(0);
  const [mobileMapOpen, setMobileMapOpen] = useState(false);
  const mobileMapDialogRef = useRef<HTMLDivElement | null>(null);
  const mapTriggerRef = useRef<HTMLElement | null>(null);
  const visibleSummaries = React.useMemo(() => filterAndSortTrails(summaries ?? [], {
    familyBiking: filterFamilyBiking, query: searchQuery, maxDuration, difficulty, sort,
  }), [summaries, filterFamilyBiking, searchQuery, maxDuration, difficulty, sort]);

  // Load the lightweight list metadata once, deferring the fetch until the
  // browser is idle after first paint so the list renders without waiting on
  // any trail geometry.
  useEffect(() => {
    let cancelled = false;
    const cancelIdle = scheduleWhenIdle(() => {
      loadTrailSummaries().then((loaded) => {
        if (!cancelled) setSummaries(loaded);
      }).catch(() => {
        if (!cancelled) setSummariesError(true);
      });
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [summariesAttempt]);

  // Fetch the selected trail's geometry on demand, caching each result by id
  // so returning to a previously viewed trail needs no extra request.
  useEffect(() => {
    if (!activeTrailId) return;
    let cancelled = false;
    getTrailById(activeTrailId).then((trail) => {
      if (cancelled) return;
      if (trail) {
        setTrailsById((previous) => ({ ...previous, [activeTrailId]: trail }));
        setTrailErrors((previous) => ({ ...previous, [activeTrailId]: undefined }));
      } else {
        setTrailErrors((previous) => ({ ...previous, [activeTrailId]: 'This trail’s details are currently unavailable. Try again or choose another trail.' }));
      }
    }).catch(() => {
      if (!cancelled) {
        setTrailErrors((previous) => ({ ...previous, [activeTrailId]: 'We couldn’t load this trail. Check your connection and try again.' }));
      }
    });
    return () => { cancelled = true; };
  }, [activeTrailId, trailAttempt]);

  // Keep the selected trail, filter, and search in sync with the URL hash
  // (deep links, back/forward).
  useEffect(() => {
    const onHashChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const updateRoute = React.useCallback((next: RouteState) => {
    setRoute(next);
    const nextHash = hashFor(next);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  const openMobileMap = React.useCallback(() => {
    mapTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMobileMapOpen(true);
  }, []);

  const closeMobileMap = React.useCallback((restoreFocus = true) => {
    setMobileMapOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => mapTriggerRef.current?.focus());
    }
  }, []);

  // The mobile map is a full-screen dialog: trap Tab inside it, lock the page
  // behind it, close on Escape, and return focus to the trigger afterwards.
  useEffect(() => {
    if (!mobileMapOpen) return undefined;
    const dialog = mobileMapDialogRef.current;
    dialog?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMobileMap(true);
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMapOpen, closeMobileMap]);

  const handleTrailSelect = React.useCallback((id: string | null) => {
    updateRoute({ ...route, trailId: id });
  }, [route, updateRoute]);

  const handleFilterChange = React.useCallback((familyBiking: boolean) => {
    updateRoute({ ...route, familyBiking });
  }, [route, updateRoute]);

  const handleSearchChange = React.useCallback((query: string) => {
    updateRoute({ ...route, query });
  }, [route, updateRoute]);

  const handleMaxDurationChange = (value: MaxDuration) => updateRoute({ ...route, maxDuration: value });
  const handleDifficultyChange = (value: DifficultyFilter) => updateRoute({ ...route, difficulty: value });
  const handleSortChange = (value: TrailSort) => updateRoute({ ...route, sort: value });
  const handleClearFilters = () => updateRoute({ trailId: route.trailId, familyBiking: false, query: '' });

  if (window.location.pathname === '/route-audit') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<RouteAuditFallback />}>
          <RouteAuditView />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (!summaries) {
    return (
      <div className="relative flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-parchment-base font-sans text-midnight-ink">
        <div className="topo pointer-events-none absolute inset-0 opacity-80" aria-hidden="true" />
        <div className="grain-overlay" aria-hidden="true" />
        {summariesError ? (
          <div className="reveal relative max-w-md px-6 text-center">
            <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-charcoal-accent/75">Field guide unavailable</p>
            <h1 className="mt-4 font-display text-[clamp(2.4rem,7vw,3.6rem)] font-normal leading-[0.95] tracking-[-0.03em]">
              Unable to load trails
            </h1>
            <p role="alert" className="mt-4 text-[13px] leading-[1.6] text-charcoal-accent">Check your connection and try again.</p>
            <button
              className="mt-6 inline-flex min-h-10 items-center rounded-full bg-sunset-orange px-5 text-[10px] font-semibold uppercase tracking-[0.12em] text-midnight-ink transition-transform hover:-translate-y-0.5 active:translate-y-0"
              onClick={() => { setSummariesError(false); setSummariesAttempt((attempt) => attempt + 1); }}
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="reveal relative text-center">
            <p className="flex items-center justify-center gap-2 font-mono text-[8px] uppercase tracking-[0.2em] text-charcoal-accent/80">
              <span className="h-1.5 w-1.5 rounded-full bg-sunset-orange" aria-hidden="true" />
              Tāmaki Makaurau · Aotearoa
            </p>
            <p className="mt-4 font-display text-[clamp(2.6rem,8vw,4rem)] font-normal leading-[0.92] tracking-[-0.035em]">
              Auckland Trail <span className="italic text-charcoal-accent">Guide</span>
            </p>
            <div className="mx-auto mt-8 h-px w-40 overflow-hidden bg-subtle-ash" aria-hidden="true">
              <div className="h-full w-1/2 bg-sunset-orange" style={{ animation: 'loader-drift 1.6s ease-in-out infinite' }} />
            </div>
            <p className="mt-4 font-mono text-[8px] uppercase tracking-[0.2em] text-charcoal-accent/75">Loading trails…</p>
          </div>
        )}
      </div>
    );
  }

  const activeTrail = activeTrailId ? trailsById[activeTrailId] : undefined;

  return (
    <ErrorBoundary>
      <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-parchment-base font-sans text-midnight-ink md:flex-row">
        <div className="relative z-10 h-full w-full shrink-0 overflow-hidden border-b border-subtle-ash md:h-full md:w-[440px] md:border-b-0 md:border-r">
          <Sidebar
            summaries={summaries}
            activeTrailId={activeTrailId}
            activeTrail={activeTrail}
            trailError={activeTrailId ? trailErrors[activeTrailId] : undefined}
            onRetryTrail={() => {
              if (!activeTrailId) return;
              setTrailErrors((previous) => ({ ...previous, [activeTrailId]: undefined }));
              setTrailAttempt((attempt) => attempt + 1);
            }}
            onTrailSelect={handleTrailSelect}
            filterFamilyBiking={filterFamilyBiking}
            onFilterChange={handleFilterChange}
            searchQuery={searchQuery}
            onSearchChange={handleSearchChange}
            maxDuration={maxDuration}
            onMaxDurationChange={handleMaxDurationChange}
            difficulty={difficulty}
            onDifficultyChange={handleDifficultyChange}
            sort={sort}
            onSortChange={handleSortChange}
            onClearFilters={handleClearFilters}
            onPreloadMap={preloadMap}
            onPreloadDetailView={preloadDetailView}
            onOpenMap={openMobileMap}
          />
        </div>

        <div className="relative hidden min-h-0 w-full flex-1 md:block md:h-full">
          <Suspense fallback={<MapFallback />}>
            <TrailMap
              summaries={visibleSummaries}
              activeTrail={activeTrail ?? null}
              activeTrailId={activeTrailId}
              onTrailSelect={handleTrailSelect}
              filterFamilyBiking={filterFamilyBiking}
              searchQuery={searchQuery}
            />
          </Suspense>
        </div>

        {mobileMapOpen && (
          <div
            ref={mobileMapDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Trail map"
            tabIndex={-1}
            className="fixed inset-0 z-50 flex flex-col bg-parchment-base outline-none md:hidden"
          >
            <div className="relative min-h-0 flex-1">
              <Suspense fallback={<MapFallback />}>
                <TrailMap
                  summaries={visibleSummaries}
                  activeTrail={activeTrail ?? null}
                  activeTrailId={activeTrailId}
                  onTrailSelect={(id) => {
                    handleTrailSelect(id);
                    setMobileMapOpen(false);
                  }}
                  filterFamilyBiking={filterFamilyBiking}
                  searchQuery={searchQuery}
                />
              </Suspense>
              <button
                type="button"
                onClick={() => closeMobileMap(true)}
                className="absolute left-3 top-3 z-20 inline-flex min-h-11 items-center gap-2 rounded-full border border-white/70 bg-clean-canvas/90 px-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-midnight-ink shadow-[0_18px_50px_-28px_rgba(23,32,26,0.55)] backdrop-blur-md transition-colors hover:bg-clean-canvas"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Close map
              </button>
            </div>
          </div>
        )}

        <div className="grain-overlay" aria-hidden="true" />
      </div>
    </ErrorBoundary>
  );
}

function MapFallback() {
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#e9e3d5]">
      <div className="topo absolute inset-0 opacity-80" aria-hidden="true" />
      <div
        className="absolute inset-0 opacity-40"
        style={{
          backgroundImage: [
            'linear-gradient(rgba(71,82,63,0.12) 1px, transparent 1px)',
            'linear-gradient(90deg, rgba(71,82,63,0.12) 1px, transparent 1px)',
          ].join(', '),
          backgroundSize: '72px 72px',
        }}
        aria-hidden="true"
      />
      <div className="absolute inset-0 grid place-items-center">
        <div className="flex items-center gap-2 rounded-full border border-white/70 bg-clean-canvas/85 px-4 py-2 shadow-[0_18px_50px_-28px_rgba(23,32,26,0.55)] backdrop-blur-md">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sunset-orange" aria-hidden="true" />
          <span className="font-mono text-[8px] uppercase tracking-[0.18em] text-charcoal-accent">Loading map…</span>
        </div>
      </div>
    </div>
  );
}

function RouteAuditFallback() {
  return (
    <div className="grid h-[100dvh] place-items-center bg-parchment-base text-midnight-ink">
      <span className="font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-charcoal-accent">Loading route audit…</span>
    </div>
  );
}
