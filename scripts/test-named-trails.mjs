import https from 'https';
import fs from 'fs';

// Read generated-trails.ts since all trails now live there.
const dataTs = fs.readFileSync('src/generated-trails.ts', 'utf8');

// Extract trail IDs and path coordinates
const trailRegex = /id:\s*"([^"]+)",\s*\n\s*name:\s*"([^"]+)",[\s\S]*?path:\s*\[([\s\S]*?)\],/g;
let match;
const trails = [];

while ((match = trailRegex.exec(dataTs)) !== null) {
  const id = match[1];
  const name = match[2];
  const pathStr = match[3];
  
  const coordRegex = /{\s*lng:\s*([\d.-]+),\s*lat:\s*([\d.-]+)\s*}/g;
  const coords = [];
  let cm;
  while ((cm = coordRegex.exec(pathStr)) !== null) {
    coords.push({ lng: parseFloat(cm[1]), lat: parseFloat(cm[2]) });
  }
  
  trails.push({ id, name, coords });
}

console.log(`Found ${trails.length} trails`);

// For each trail, try to query OSM for named paths nearby
async function queryOSM(query) {
  return new Promise((resolve, reject) => {
    const postData = `data=${encodeURIComponent(query)}`;
    const req = https.request({
      hostname: 'overpass-api.de',
      path: '/api/interpreter',
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
        'Origin': 'https://overpass-turbo.eu',
        'Referer': 'https://overpass-turbo.eu/',
      }
    }, (res) => {
      let body = '';
      res.on('data', (c) => body += c);
      res.on('end', () => {
        if (res.statusCode === 200) resolve(JSON.parse(body));
        else reject(new Error(`Status ${res.statusCode}: ${body.substring(0, 200)}`));
      });
    });
    req.write(postData);
    req.end();
  });
}

// Process first 5 trails to test
async function main() {
  for (let i = 0; i < Math.min(5, trails.length); i++) {
    const trail = trails[i];
    const center = trail.coords[Math.floor(trail.coords.length / 2)];
    
    // Look for named ways near the trail's center
    const query = `[out:json];
(
  way["name"](around:500,${center.lat},${center.lng});
  relation["name"](around:500,${center.lat},${center.lng});
);
out tags;`;
    
    try {
      const result = await queryOSM(query);
      const namedFeatures = result.elements.filter(e => e.tags?.name);
      console.log(`\n${trail.name} (${trail.id}):`);
      console.log(`  Center: ${center.lat}, ${center.lng}`);
      console.log(`  Named elements nearby: ${namedFeatures.length}`);
      namedFeatures.slice(0, 10).forEach(e => {
        console.log(`    [${e.type}] ${e.tags.name} (${e.tags.highway || e.tags.route || e.tags.leisure || '?'})`);
      });
    } catch (err) {
      console.log(`\n${trail.name}: Error - ${err.message}`);
    }
    
    // Be nice to the API
    await new Promise(r => setTimeout(r, 2000));
  }
}

main();
