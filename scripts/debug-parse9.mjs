import fs from 'fs';

const source = fs.readFileSync('src/data.ts', 'utf8');
const marker = 'export const TRAILS: Trail[] = [';
const start = source.indexOf(marker);
const body = source.substring(start + marker.length);

// Properly count braces tracking both [ and ] and strings
let braceDepth = 0, bracketDepth = 0;
let inStr = false;
let openCount = 0, closeCount = 0;
let maxDepth = 0;

for (let i = 0; i < body.length; i++) {
  const ch = body[i];
  if (ch === '"') { inStr = !inStr; continue; }
  if (inStr) continue;
  if (ch === '{') { braceDepth++; openCount++; maxDepth = Math.max(maxDepth, braceDepth); }
  else if (ch === '}') { braceDepth--; closeCount++; }
  else if (ch === '[') bracketDepth++;
  else if (ch === ']') bracketDepth--;
}

console.log(`{ count: ${openCount}`);
console.log(`} count: ${closeCount}`);
console.log(`Difference: ${openCount - closeCount}`);
console.log(`Max braceDepth: ${maxDepth}`);
console.log(`Final braceDepth: ${braceDepth}`);
console.log(`Final bracketDepth: ${bracketDepth}`);

// Now parse trails properly
let i = 0;
let trailCount = 0;
const trails = [];

while (i < body.length) {
  while (i < body.length && ' \n\r\t,'.includes(body[i])) i++;
  if (i >= body.length || body[i] !== '{') break;
  
  braceDepth = 0; bracketDepth = 0; inStr = false;
  const startIdx = i;
  
  while (i < body.length) {
    const ch = body[i];
    if (ch === '"') { inStr = !inStr; i++; continue; }
    if (inStr) { i++; continue; }
    if (ch === '{') braceDepth++;
    else if (ch === '}') {
      braceDepth--;
      if (braceDepth === 0 && bracketDepth === 0) { i++; break; }
    }
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth--;
    i++;
  }
  
  if (braceDepth !== 0) break;
  
  const text = body.substring(startIdx, i);
  const idMatch = text.match(/id:\s*"([^"]+)"/);
  if (idMatch) {
    trailCount++;
    const pathMatch = text.match(/path:\s*\[/);
    const elevMatch = text.match(/elevationProfile:\s*\[/);
    if (trailCount <= 3) {
      const pathCount = (text.match(/lng:/g) || []).length;
      const elevCount = (text.match(/distance:/g) || []).filter((_, j) => j % 2 === 0).length;
      console.log(`Trail ${trailCount}: ${idMatch[1]}, path=${pathMatch ? 'yes' : 'no'}, elev=${elevMatch ? 'yes' : 'no'}, coords=${pathCount}`);
    }
  }
  i++;
}
console.log(`\nTotal trails parsed: ${trailCount}`);
