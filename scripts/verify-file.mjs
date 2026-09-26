import fs from 'fs';

// Verify public/trails/ since all trails now live there as per-trail files.
const trails = fs.readdirSync('public/trails')
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(fs.readFileSync(`public/trails/${file}`, 'utf8')));

console.log('Trail count: ' + trails.length);

const withPath = trails.filter((t) => Array.isArray(t.path) && t.path.length > 0).length;
const withElevation = trails.filter((t) => Array.isArray(t.elevationProfile) && t.elevationProfile.length > 0).length;
console.log('With path: ' + withPath + ', with elevationProfile: ' + withElevation);

// Show first trail elevation profile
const first = trails[0];
console.log('\nFirst trail (' + first.id + ') elevation profile:');
for (const ep of first.elevationProfile) {
  console.log('  ' + ep.distance + 'km → ' + ep.elevation + 'm');
}
