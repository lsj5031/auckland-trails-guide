import React, { useState } from 'react';
import { Trail } from '../types';
import ElevationProfile from './ElevationProfile';
import { Clock, Map as MapIcon, Bike, Navigation, ChevronLeft, ArrowRight, Filter } from 'lucide-react';
import { cn } from '../utils';

interface SidebarProps {
  trails: Trail[];
  activeTrailId: string | null;
  onTrailSelect: (id: string | null) => void;
}

export default function Sidebar({ trails, activeTrailId, onTrailSelect }: SidebarProps) {
  const [filterFamilyBiking, setFilterFamilyBiking] = useState(false);

  const activeTrail = trails.find(t => t.id === activeTrailId);

  const filteredTrails = trails.filter(trail => {
    if (filterFamilyBiking && !trail.familyBiking) return false;
    return true;
  });

  if (activeTrail) {
    return (
      <div className="w-full h-full bg-parchment-base text-midnight-ink border-r border-subtle-ash flex flex-col transition-all">
        <div className="p-6 border-b border-subtle-ash bg-clean-canvas text-midnight-ink">
          <button 
            onClick={() => onTrailSelect(null)}
            className="flex items-center text-sm text-charcoal-accent hover:text-midnight-ink transition-colors mb-4 group"
          >
            <ChevronLeft className="w-4 h-4 mr-1 group-hover:-translate-x-1 transition-transform" />
            Back to trails
          </button>
          
          <h2 className="text-[30px] leading-[1.15] tracking-[-0.017em] font-bold text-midnight-ink mb-2">
            {activeTrail.name}
          </h2>
          
          <div className="flex flex-wrap gap-2 mb-4">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-[4px] text-[10px] font-bold uppercase tracking-wider bg-pale-earth text-midnight-ink border border-subtle-ash">
              {activeTrail.difficulty}
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-[4px] text-[10px] font-bold uppercase tracking-wider bg-parchment-base text-midnight-ink border border-subtle-ash">
              <Clock className="w-3 h-3 mr-1" />
              ~{activeTrail.durationMinutes} mins
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-[4px] text-[10px] font-bold uppercase tracking-wider bg-parchment-base text-midnight-ink border border-subtle-ash">
              <MapIcon className="w-3 h-3 mr-1" />
              {activeTrail.distanceKm} km
            </span>
          </div>

          <p className="text-midnight-ink text-[16px] leading-[1.5] tracking-[-0.006em]">
            {activeTrail.description}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTrail.familyBiking && (
            <div className="bg-clean-canvas rounded-[4px] p-4 flex items-start border border-subtle-ash">
              <div className="bg-goldenrod-pop p-2 rounded-[4px] mr-3 text-midnight-ink shrink-0">
                <Bike className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-[16px] font-bold text-midnight-ink leading-[1.5]">Great for Family Biking</h4>
                <p className="text-[14px] text-midnight-ink mt-1 opacity-80 leading-[1.71]">This trail profile is optimal for kids and family bike rides.</p>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-[18px] font-bold text-midnight-ink leading-[1.33] tracking-[-0.014em] flex items-center mb-3">
              <Navigation className="w-4 h-4 mr-2" />
              Parking Location
            </h3>
            <div className="bg-clean-canvas rounded-[4px] p-4 border border-subtle-ash">
              <h4 className="font-bold text-midnight-ink text-[16px] leading-[1.5] tracking-[-0.006em]">{activeTrail.parking.name}</h4>
              <p className="text-[14px] text-midnight-ink opacity-80 mt-2 leading-[1.71]">{activeTrail.parking.description}</p>
              <a 
                href={`https://www.google.com/maps/dir/?api=1&destination=${activeTrail.parking.coordinate.lat},${activeTrail.parking.coordinate.lng}`}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center px-4 py-1.5 text-[14px] leading-[1.71] font-bold bg-sunset-orange text-midnight-ink hover:opacity-90 transition-opacity rounded-full border border-charcoal-accent/20"
              >
                <Navigation className="w-3 h-3 mr-2" />
                Get Directions
              </a>
            </div>
          </div>

          <div>
            <ElevationProfile data={activeTrail.elevationProfile} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-parchment-base border-r border-subtle-ash flex flex-col transition-all">
      <div className="p-6 border-b border-subtle-ash bg-clean-canvas">
        <h1 className="text-[30px] font-bold text-midnight-ink leading-[1.15] tracking-[-0.017em]">Auckland Trail<br/>Guide</h1>
        <p className="text-[14px] text-midnight-ink opacity-80 mt-1 leading-[1.71]">Interactive guide to ~1.5 hour walks.</p>
        
        <div className="mt-6 flex items-center">
          <button
            onClick={() => setFilterFamilyBiking(!filterFamilyBiking)}
            className={cn(
               "flex justify-center items-center px-[14px] py-[4px] text-[16px] leading-[1.5] transition-all border",
               filterFamilyBiking 
                ? "bg-muted-sage border-midnight-ink text-midnight-ink rounded-full" 
                : "bg-transparent border-charcoal-accent text-midnight-ink hover:bg-subtle-ash/50 rounded-full"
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
            <p className="text-midnight-ink text-[14px] opacity-80">No trails match your current filters.</p>
            <button 
              onClick={() => setFilterFamilyBiking(false)}
              className="text-midnight-ink font-bold text-[14px] mt-2 hover:underline opacity-80"
            >
              Clear filters
            </button>
          </div>
        ) : (
          filteredTrails.map(trail => {
            return (
              <button
                key={trail.id}
                onClick={() => onTrailSelect(trail.id)}
                className="w-full text-left bg-clean-canvas p-4 border border-subtle-ash rounded-[4px] opacity-100 hover:border-charcoal-accent transition-all group flex flex-col focus:outline-none focus:ring-2 focus:ring-charcoal-accent focus:ring-offset-2"
              >
                <div className="flex justify-between items-start w-full mb-1">
                  <h3 className="font-bold text-midnight-ink text-[18px] leading-[1.33] tracking-[-0.014em] group-hover:underline transition-all">{trail.name}</h3>
                  {trail.familyBiking ? (
                    <span className="text-[10px] bg-goldenrod-pop text-midnight-ink px-2 py-0.5 rounded-[4px] font-bold uppercase tracking-wider flex-shrink-0 ml-2">Family Bike</span>
                  ) : (
                    <span className="text-[10px] bg-subtle-ash text-midnight-ink px-2 py-0.5 rounded-[4px] font-bold uppercase tracking-wider flex-shrink-0 ml-2">Walking Only</span>
                  )}
                </div>
                
                <p className="text-[14px] text-midnight-ink leading-[1.71] mb-3 truncate w-full pr-4 opacity-80">{trail.description}</p>
                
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
            );
          })
        )}
      </div>
      <div className="p-6 bg-deep-plum border-t border-subtle-ash mt-auto text-midnight-ink">
        <div className="flex items-center justify-between text-[12px] font-bold">
          <div className="flex items-center space-x-2">
            <div className="w-2 h-2 rounded-full bg-midnight-ink"></div>
            <span>OpenStreetMap Routing Full</span>
          </div>
        </div>
      </div>
    </div>
  );
}
