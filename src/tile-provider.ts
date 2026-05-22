export interface TileProvider {
  url: string;
  attribution: string;
}

const providers: Record<string, TileProvider> = {
  carto: {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: '&copy; <a href="https://carto.com/">Carto</a>',
  },
};

// Read tile provider from Vite env var; falls back to CartoDB
const providerKey: string = (import.meta as unknown as Record<string, Record<string, string>>).env
    ?.VITE_TILE_PROVIDER ?? 'carto';

export function getTileProvider(): TileProvider {
  return providers[providerKey] ?? providers.carto;
}
