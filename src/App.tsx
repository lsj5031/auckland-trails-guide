import React, { useState } from 'react';
import { TRAILS } from './data';
import TrailMap from './components/Map';
import Sidebar from './components/Sidebar';

export default function App() {
  const [activeTrailId, setActiveTrailId] = useState<string | null>(null);

  return (
    <div className="flex h-[100dvh] w-full bg-parchment-base text-midnight-ink font-sans flex-col md:flex-row">
      <div className="w-full h-1/2 md:h-full md:w-[400px] flex-shrink-0 z-10 shadow-xl overflow-hidden">
        <Sidebar 
          trails={TRAILS} 
          activeTrailId={activeTrailId} 
          onTrailSelect={setActiveTrailId} 
        />
      </div>
      
      <div className="flex-1 relative h-1/2 md:h-full w-full">
        <TrailMap 
          trails={TRAILS} 
          activeTrailId={activeTrailId} 
          onTrailSelect={setActiveTrailId} 
        />
      </div>
    </div>
  );
}
