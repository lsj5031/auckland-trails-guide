import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Check, ChevronLeft, ChevronRight, Clipboard, ExternalLink, MapPin, RotateCcw, X } from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import type { Coordinate } from '../types';
import { getTileProvider } from '../tile-provider';

// Injected by vite.config.ts from a hash of public/route-audit-data.json so the
// audit snapshot is cache-busted the same way as the trail JSON.
declare const __AUDIT_DATA_VERSION__: string;

interface AuditCandidate {
  objectId: number;
  itemId: number | null;
  name: string;
  pathStart: string;
  type: string;
  councilDistanceKm: number | null;
  tracedDistanceKm: number;
  distanceRatio: number | null;
  parkingDistanceKm: number;
  score: number;
  path: Coordinate[];
}

interface AuditTrail {
  id: string;
  name: string;
  distanceKm: number;
  parking: {
    name: string;
    description: string;
    coordinate: Coordinate;
  };
  status: 'verified' | 'partial' | 'manual-review-needed';
  source: string;
  sourceIds: string[];
  notes: string;
  appDistanceKm: number;
  appPath: Coordinate[];
  candidates: AuditCandidate[];
}

interface AuditData {
  generatedOn: string;
  source: string;
  trails: AuditTrail[];
}

type ReviewAction = 'approved-council-candidate' | 'rejected-council-candidate' | 'manual-review-needed';

interface ReviewDecision {
  action: ReviewAction;
  candidateObjectId: number | null;
  candidateItemId: number | null;
  candidateName: string | null;
  reviewedOn: string;
  notes: string;
}

type ReviewDecisions = Record<string, ReviewDecision>;

interface ReviewDecisionsFile {
  decisions: ReviewDecisions;
  exportedOn: string;
  source: string;
}

const statusLabels: Record<AuditTrail['status'], string> = {
  verified: 'Council route',
  partial: 'Council line',
  'manual-review-needed': 'Needs review',
};

const DECISIONS_STORAGE_KEY = 'auckland-trails-route-review-decisions';
const COUNCIL_AKL_PATHS_URL = 'https://www.aucklandcouncil.govt.nz/en/parks-recreation/get-outdoors/aklpaths.html';

function BoundsController({ trail, candidate }: { trail: AuditTrail; candidate: AuditCandidate | null }) {
  const map = useMap();

  useEffect(() => {
    const points = [
      ...trail.appPath,
      ...(candidate?.path ?? []),
      trail.parking.coordinate,
    ].map((point) => [point.lat, point.lng] as L.LatLngTuple);
    const bounds = L.latLngBounds(points);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [50, 50] });
    }
  }, [candidate, map, trail]);

  return null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createParkingIcon(parkingName: string) {
  const label = `Suggested start: ${parkingName}`;
  return L.divIcon({
    className: '',
    html: `<div role="img" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" style="width:28px;height:28px;border-radius:50%;background:#ffffff;border:3px solid #000000;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.25);font:700 12px Inter, sans-serif;">P</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 28],
  });
}

export default function RouteAuditView() {
  const [data, setData] = useState<AuditData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [showAppRoute, setShowAppRoute] = useState(true);
  const [decisions, setDecisions] = useState<ReviewDecisions>({});
  const [draftNotes, setDraftNotes] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'copied'>('idle');

  useEffect(() => {
    fetch(`/route-audit-data.json?v=${__AUDIT_DATA_VERSION__}`)
      .then((response) => {
        if (!response.ok) throw new Error(`Route audit data failed to load (${response.status})`);
        return response.json() as Promise<AuditData>;
      })
      .then(setData)
      .catch((cause: Error) => setError(cause.message));
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadDecisions() {
      const fileDecisions = await fetch('/route-review-decisions.json')
        .then((response) => response.ok ? response.json() as Promise<ReviewDecisionsFile> : null)
        .then((file) => file?.decisions ?? {})
        .catch(() => ({}));

      let localDecisions: ReviewDecisions = {};
      const raw = window.localStorage.getItem(DECISIONS_STORAGE_KEY);
      if (raw) {
        try {
          localDecisions = JSON.parse(raw) as ReviewDecisions;
        } catch {
          localDecisions = {};
        }
      }

      if (!cancelled) {
        setDecisions({ ...fileDecisions, ...localDecisions });
      }
    }

    loadDecisions();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem(DECISIONS_STORAGE_KEY, JSON.stringify(decisions, null, 2));
  }, [decisions]);

  const trail = data?.trails[activeIndex] ?? null;
  const candidate = trail?.candidates[candidateIndex] ?? null;
  const decision = trail ? decisions[trail.id] : null;
  const tileProvider = getTileProvider();
  const reviewJson = useMemo(() => JSON.stringify(decisionsPayload(decisions), null, 2), [decisions]);
  const reviewJsonDownloadUrl = useMemo(() => (
    `data:application/json;charset=utf-8,${encodeURIComponent(`${reviewJson}\n`)}`
  ), [reviewJson]);
  const counts = useMemo(() => {
    if (!data) return null;
    return data.trails.reduce<Record<AuditTrail['status'], number>>((acc, item) => {
      acc[item.status] += 1;
      return acc;
    }, { verified: 0, partial: 0, 'manual-review-needed': 0 });
  }, [data]);
  const decisionCounts = useMemo(() => Object.values(decisions).reduce<Record<ReviewAction, number>>((acc, item) => {
    acc[item.action] += 1;
    return acc;
  }, { 'approved-council-candidate': 0, 'rejected-council-candidate': 0, 'manual-review-needed': 0 }), [decisions]);

  function selectTrail(index: number) {
    setActiveIndex(index);
    const nextTrail = data?.trails[index];
    const nextDecision = nextTrail ? decisions[nextTrail.id] : null;
    const decidedIndex = nextDecision?.candidateObjectId
      ? nextTrail?.candidates.findIndex((item) => item.objectId === nextDecision.candidateObjectId)
      : -1;
    setCandidateIndex(decidedIndex != null && decidedIndex >= 0 ? decidedIndex : 0);
    setDraftNotes(nextDecision?.notes ?? '');
    setCopyState('idle');
  }

  function saveDecision(action: ReviewAction) {
    if (!trail) return;
    const nextDecision: ReviewDecision = {
      action,
      candidateObjectId: action === 'manual-review-needed' ? null : candidate?.objectId ?? null,
      candidateItemId: action === 'manual-review-needed' ? null : candidate?.itemId ?? null,
      candidateName: action === 'manual-review-needed' ? null : candidate?.name ?? null,
      reviewedOn: new Date().toISOString(),
      notes: draftNotes.trim(),
    };
    setDecisions((current) => ({ ...current, [trail.id]: nextDecision }));
  }

  function clearDecision() {
    if (!trail) return;
    setDecisions((current) => {
      const next = { ...current };
      delete next[trail.id];
      return next;
    });
    setDraftNotes('');
  }

  async function copyDecisions() {
    try {
      await navigator.clipboard.writeText(reviewJson);
      setCopyState('copied');
    } catch {
      // Fallback: select the textarea so the user can press Ctrl+C manually
      const textarea = document.getElementById('review-json') as HTMLTextAreaElement | null;
      textarea?.focus();
      textarea?.select();
    }
  }

  if (error) {
    return (
      <div className="h-[100dvh] grid place-items-center bg-parchment-base text-midnight-ink p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-bold mb-2">Route audit data unavailable</h1>
          <p className="text-sm opacity-80">{error}</p>
        </div>
      </div>
    );
  }

  if (!data || !trail) {
    return (
      <div className="h-[100dvh] grid place-items-center bg-parchment-base text-midnight-ink">
        <span className="text-sm font-bold uppercase tracking-wider">Loading route audit</span>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] bg-parchment-base text-midnight-ink grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)]">
      <aside className="min-h-0 border-r border-subtle-ash bg-clean-canvas flex flex-col">
        <div className="p-4 border-b border-subtle-ash">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h1 className="text-lg font-bold leading-tight">Route Audit</h1>
            <div className="flex gap-2">
              <a
                className="inline-flex items-center gap-1 text-xs font-bold border border-subtle-ash rounded-[4px] px-2 py-1 hover:bg-parchment-base"
                href={COUNCIL_AKL_PATHS_URL}
                rel="noreferrer"
                target="_blank"
              >
                Council
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                className="inline-flex items-center gap-1 text-xs font-bold border border-subtle-ash rounded-[4px] px-2 py-1 hover:bg-parchment-base"
                href="/"
              >
                App
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <StatusCount label="Council" value={counts?.verified ?? 0} />
            <StatusCount label="Partial" value={counts?.partial ?? 0} />
            <StatusCount label="Review" value={counts?.['manual-review-needed'] ?? 0} />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <StatusCount label="Approved" value={decisionCounts['approved-council-candidate']} />
            <StatusCount label="Rejected" value={decisionCounts['rejected-council-candidate']} />
            <StatusCount label="Manual" value={decisionCounts['manual-review-needed']} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              className="inline-flex justify-center items-center gap-1 border border-subtle-ash rounded-[4px] px-2 py-1.5 text-xs font-bold hover:bg-parchment-base"
              onClick={copyDecisions}
              type="button"
            >
              <Clipboard className="w-3 h-3" />
              {copyState === 'copied' ? 'Copied' : 'Copy'}
            </button>
            <a
              className="inline-flex justify-center items-center gap-1 border border-subtle-ash rounded-[4px] px-2 py-1.5 text-xs font-bold hover:bg-parchment-base"
              download="route-review-decisions.json"
              href={reviewJsonDownloadUrl}
            >
              <ExternalLink className="w-3 h-3" />
              Export
            </a>
          </div>
          <textarea
            className="mt-3 h-20 w-full border border-subtle-ash rounded-[4px] bg-parchment-base px-2 py-1.5 font-mono text-[10px] leading-snug"
            id="review-json"
            readOnly
            value={reviewJson}
          />
        </div>

        <div className="overflow-y-auto">
          {data.trails.map((item, index) => (
            <button
              className={`w-full text-left p-3 border-b border-subtle-ash hover:bg-parchment-base ${index === activeIndex ? 'bg-pale-earth' : 'bg-clean-canvas'}`}
              key={item.id}
              onClick={() => selectTrail(index)}
              type="button"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold leading-tight">{index + 1}. {item.name}</span>
                <span className="text-[10px] font-bold uppercase border border-subtle-ash rounded-[4px] px-1.5 py-0.5 shrink-0">
                  {decisionLabel(decisions[item.id], item)}
                </span>
              </div>
              <div className="mt-1 text-xs opacity-70">
                App {item.distanceKm} km · {item.candidates[0]?.name ?? 'No council candidate'}
              </div>
            </button>
          ))}
        </div>
      </aside>

      <main className="min-h-0 grid grid-rows-[auto_minmax(0,1fr)]">
        <section className="bg-clean-canvas border-b border-subtle-ash p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs uppercase font-bold opacity-60">{activeIndex + 1} of {data.trails.length}</div>
              <h2 className="text-2xl font-bold leading-tight">{trail.name}</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge>{statusLabels[trail.status]}</Badge>
                <Badge>{trail.source}</Badge>
                <Badge>App {trail.distanceKm} km</Badge>
                <Badge>Line {trail.appDistanceKm} km</Badge>
                {decision && <Badge>{decisionSummary(decision)}</Badge>}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                className="inline-flex items-center gap-1 border border-subtle-ash rounded-[4px] px-3 py-2 text-sm font-bold hover:bg-parchment-base"
                onClick={() => selectTrail(Math.max(0, activeIndex - 1))}
                type="button"
              >
                <ChevronLeft className="w-4 h-4" />
                Prev
              </button>
              <button
                className="inline-flex items-center gap-1 border border-subtle-ash rounded-[4px] px-3 py-2 text-sm font-bold hover:bg-parchment-base"
                onClick={() => selectTrail(Math.min(data.trails.length - 1, activeIndex + 1))}
                type="button"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div>
              <label className="text-xs uppercase font-bold opacity-60" htmlFor="candidate-select">Council candidate</label>
              <select
                className="mt-1 w-full border border-subtle-ash rounded-[4px] bg-white px-3 py-2 text-sm"
                id="candidate-select"
                onChange={(event) => {
                  setCandidateIndex(Number(event.target.value));
                  setCopyState('idle');
                }}
                value={candidateIndex}
              >
                {trail.candidates.map((item, index) => (
                  <option key={`${item.objectId}-${index}`} value={index}>
                    {item.name} · {formatKm(item.councilDistanceKm)} · start {formatKm(item.parkingDistanceKm)}
                  </option>
                ))}
              </select>
              {candidate && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  {candidate.itemId && (
                    <a
                      className="inline-flex items-center gap-1 font-bold underline underline-offset-2"
                      href={`https://www.aucklandcouncil.govt.nz/en/parks-recreation/get-outdoors/aklpaths/path-detail/${candidate.itemId}.html`}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Council detail
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <a
                    className="inline-flex items-center gap-1 font-bold underline underline-offset-2"
                    href={`${data.source}/query?where=OBJECTID%3D${candidate.objectId}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    ArcGIS feature
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
              <p className="mt-2 text-sm leading-relaxed opacity-80">{trail.notes}</p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-sm">
              <Metric label="Council" value={candidate ? formatKm(candidate.councilDistanceKm) : 'n/a'} />
              <Metric label="Candidate Line" value={candidate ? formatKm(candidate.tracedDistanceKm) : 'n/a'} />
              <Metric label="Start Gap" value={candidate ? formatKm(candidate.parkingDistanceKm) : 'n/a'} />
              <Metric label="Match Score" value={candidate ? candidate.score.toString() : 'n/a'} />
            </div>
          </div>

          <div className="mt-4 grid gap-3 xl:grid-cols-[minmax(0,1fr)_auto]">
            <textarea
              className="min-h-[72px] w-full border border-subtle-ash rounded-[4px] bg-white px-3 py-2 text-sm resize-y"
              onChange={(event) => setDraftNotes(event.target.value)}
              placeholder="Review notes"
              value={draftNotes}
            />
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-1 gap-2">
              <button
                className="inline-flex items-center justify-center gap-1 rounded-[4px] bg-[#0f7a3a] text-white px-3 py-2 text-sm font-bold hover:opacity-90"
                disabled={!candidate}
                onClick={() => saveDecision('approved-council-candidate')}
                type="button"
              >
                <Check className="w-4 h-4" />
                Approve
              </button>
              <button
                className="inline-flex items-center justify-center gap-1 rounded-[4px] bg-midnight-ink text-white px-3 py-2 text-sm font-bold hover:opacity-90"
                disabled={!candidate}
                onClick={() => saveDecision('rejected-council-candidate')}
                type="button"
              >
                <X className="w-4 h-4" />
                Reject
              </button>
              <button
                className="inline-flex items-center justify-center gap-1 rounded-[4px] border border-subtle-ash px-3 py-2 text-sm font-bold hover:bg-parchment-base"
                onClick={() => saveDecision('manual-review-needed')}
                type="button"
              >
                Manual
              </button>
              <button
                className="inline-flex items-center justify-center gap-1 rounded-[4px] border border-subtle-ash px-3 py-2 text-sm font-bold hover:bg-parchment-base"
                onClick={clearDecision}
                type="button"
              >
                <RotateCcw className="w-4 h-4" />
                Clear
              </button>
            </div>
          </div>
        </section>

        <section className="relative min-h-0">
          <MapContainer center={[-36.85, 174.77]} zoom={11} zoomControl className="w-full h-full">
            <TileLayer attribution={tileProvider.attribution} url={tileProvider.url} />
            <BoundsController trail={trail} candidate={candidate} />
            {candidate && (
              <Polyline
                positions={candidate.path.map((point) => [point.lat, point.lng] as L.LatLngTuple)}
                pathOptions={{ color: '#0f7a3a', weight: 7, opacity: 0.85, lineCap: 'round', lineJoin: 'round' }}
              />
            )}
            {showAppRoute && (
              <Polyline
                positions={trail.appPath.map((point) => [point.lat, point.lng] as L.LatLngTuple)}
                pathOptions={{ color: '#f9a916', weight: 4, opacity: 0.8, dashArray: '8 6', lineCap: 'round', lineJoin: 'round' }}
              />
            )}
            <Marker position={[trail.parking.coordinate.lat, trail.parking.coordinate.lng]} icon={createParkingIcon(trail.parking.name)} />
          </MapContainer>

          <div className="absolute left-4 top-4 z-[500] max-w-[280px] bg-white border border-subtle-ash rounded-[4px] shadow-sm p-3 text-sm">
            <label className="flex items-center gap-2 font-bold">
              <input
                checked={showAppRoute}
                onChange={(event) => setShowAppRoute(event.target.checked)}
                type="checkbox"
              />
              Show app route
            </label>
            <div className="mt-2 grid gap-1 text-xs">
              <LegendSwatch color="#0f7a3a" label="Council candidate" />
              <LegendSwatch color="#f9a916" label="Current app route" dashed />
              <div className="flex items-start gap-2"><MapPin className="w-3 h-3 shrink-0 mt-0.5" /> <span className="min-w-0">Suggested start: {trail.parking.name}</span></div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function StatusCount({ label, value }: { label: string; value: number }) {
  return (
    <div className="border border-subtle-ash rounded-[4px] p-2">
      <div className="text-lg font-bold">{value}</div>
      <div className="text-[10px] uppercase font-bold opacity-60">{label}</div>
    </div>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center border border-subtle-ash rounded-[4px] px-2 py-1 text-xs font-bold uppercase">
      {children}
    </span>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-subtle-ash rounded-[4px] p-2">
      <div className="text-[10px] uppercase font-bold opacity-60">{label}</div>
      <div className="font-bold">{value}</div>
    </div>
  );
}

function LegendSwatch({ color, dashed, label }: { color: string; dashed?: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="block w-6"
        style={{ borderTop: `3px ${dashed ? 'dashed' : 'solid'} ${color}` }}
      />
      {label}
    </div>
  );
}

function formatKm(value: number | null) {
  if (value == null || Number.isNaN(value)) return 'n/a';
  return `${Number(value.toFixed(2))} km`;
}

function decisionLabel(decision: ReviewDecision | undefined, item: AuditTrail) {
  if (!decision) return item.status === 'verified' ? 'OK' : item.status === 'partial' ? 'Part' : 'Review';
  if (decision.action === 'approved-council-candidate') return 'Approved';
  if (decision.action === 'rejected-council-candidate') return 'Rejected';
  return 'Manual';
}

function decisionSummary(decision: ReviewDecision) {
  if (decision.action === 'approved-council-candidate') return `Approved: ${decision.candidateName ?? 'Council candidate'}`;
  if (decision.action === 'rejected-council-candidate') return `Rejected: ${decision.candidateName ?? 'Council candidate'}`;
  return 'Manual review';
}

function decisionsPayload(decisions: ReviewDecisions) {
  return {
    exportedOn: new Date().toISOString(),
    source: 'route-audit',
    decisions,
  };
}
