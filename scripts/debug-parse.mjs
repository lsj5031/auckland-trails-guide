import fs from 'fs';

const source = fs.readFileSync('src/data.ts.bak', 'utf8');

// Try simpler approach - split by trail objects
const lines = source.split('\n');
let trailStart = -1;
const trailBlocks = [];

for (let i = 0; i < lines.length; i++) {
  const trimmed = lines[i].trim();
  if (trimmed === '{' && trailStart === -1) {
    trailStart = i;
  } else if (trailStart >= 0 && (trimmed === '},' || trimmed === '}')) {
    trailBlocks.push(lines.slice(trailStart, i + 1).join('\n'));
    trailStart = -1;
  }
}

console.log('Blocks found:', trailBlocks.length);

if (trailBlocks.length > 0) {
  const block = trailBlocks[0];
  console.log('First 200 chars:', block.substring(0, 200));
  
  const pathRegex = /{\s*lng:\s*([\d.-]+),\s*lat:\s*([\d.-]+)\s*}/g;
  const path = [];
  let m;
  while ((m = pathRegex.exec(block)) !== null) {
    path.push({ lng: parseFloat(m[1]), lat: parseFloat(m[2]) });
  }
  
  // Filter out parking coordinates
  const parkingMatch = block.match(/coordinate:\s*\{\s*lng:\s*([\d.-]+),\s*lat:\s*([\d.-]+)\s*\}/);
  console.log('Parking coordinate:', parkingMatch ? `${parkingMatch[1]}, ${parkingMatch[2]}` : 'none');
  
  // The last match with {lng,lat} before 'parking' might also be from path
  console.log('All lng/lat objects found:', path.length);
  
  // Check if block has path:
  console.log('Has path::', /path:\s*\[/.test(block));
  console.log('Parking section starts at idx:', block.indexOf('parking'));
  console.log('path: section starts at idx:', block.indexOf('path:'));
  
  // Find coordinates before the parking section
  const beforeParking = block.substring(0, block.indexOf('parking'));
  const beforePath = beforeParking.match(/{\s*lng:\s*([\d.-]+),\s*lat:\s*([\d.-]+)\s*}/g);
  console.log('Coordinates before parking:', beforePath ? beforePath.length : 0);
  
  // Find coordinates after path: but before parking
  const pathSection = block.substring(block.indexOf('path: ['));
  // Match only coordinates up to the first ] that closes path
  const pathCoords = pathSection.substring(0, pathSection.indexOf('],') + 2);
  const pathCoordMatches = pathCoords.match(/{\s*lng:\s*([\d.-]+),\s*lat:\s*([\d.-]+)\s*}/g);
  console.log('Path coordinates found:', pathCoordMatches ? pathCoordMatches.length : 0);
}
