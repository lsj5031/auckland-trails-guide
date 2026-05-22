import React from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ElevationPoint } from '../types';

interface ElevationProfileProps {
  data: ElevationPoint[];
}

export default function ElevationProfile({ data }: ElevationProfileProps) {
  if (!data || data.length === 0) return null;

  return (
    <div className="h-40 w-full mt-4 bg-clean-canvas rounded-[4px] p-4 border border-subtle-ash">
      <div className="flex justify-between items-end mb-2">
        <p className="text-[12px] font-bold text-midnight-ink uppercase tracking-wider opacity-80">Elevation Profile (m)</p>
      </div>
      <div className="h-24 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 5, right: 0, left: -20, bottom: 0 }}>
            <XAxis 
              dataKey="distance" 
              tick={{ fontSize: 10, fill: '#27262b' }} 
              axisLine={false} 
              tickLine={false}
              tickFormatter={(value) => `${value}km`}
            />
            <YAxis 
              tick={{ fontSize: 10, fill: '#27262b' }} 
              axisLine={false} 
              tickLine={false}
            />
            <Tooltip 
              contentStyle={{ borderRadius: '4px', border: '1px solid #27262b', backgroundColor: '#ffffff', color: '#000000', fontSize: '12px', boxShadow: 'none' }}
              itemStyle={{ color: '#000000', fontWeight: 'bold' }}
              labelFormatter={(label) => `Distance: ${label}km`}
              formatter={(value: number) => [`${value}m`, 'Elevation']}
            />
            <defs>
              <linearGradient id="colorUv" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#e2e2e7" stopOpacity={0.6}/>
                <stop offset="95%" stopColor="#e2e2e7" stopOpacity={0.1}/>
              </linearGradient>
            </defs>
            <Area 
              type="monotone" 
              dataKey="elevation" 
              stroke="#000000" 
              fillOpacity={1}
              fill="url(#colorUv)" 
              strokeWidth={2} 
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
