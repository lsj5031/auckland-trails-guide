import https from 'https';

const query = `[out:json];(way["highway"~"footway|path|cycleway|track"](around:300,-36.9029,174.7761););out geom;`;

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
    console.log('Status:', res.statusCode);
    if (res.statusCode === 200) {
      const parsed = JSON.parse(body);
      console.log('Total elements:', parsed.elements.length);
      parsed.elements.slice(0, 5).forEach(e => {
        const name = e.tags?.name || 'unnamed';
        const highway = e.tags?.highway || '';
        console.log(`id=${e.id} name=${name} highway=${highway} geom=${e.geometry?.length || 0}`);
      });
      // Show all unique names
      const names = [...new Set(parsed.elements.map(e => e.tags?.name).filter(Boolean))];
      console.log('Trail names found:', names.join(', '));
    } else {
      console.log(body.substring(0, 1000));
    }
  });
});
req.write(postData);
req.end();
