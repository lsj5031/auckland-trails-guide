import fs from 'fs';

const source = fs.readFileSync('src/data.ts', 'utf8');
const marker = 'export const TRAILS: Trail[] = [';
const start = source.indexOf(marker);
const body = source.substring(start + marker.length);

// Count ALL { and } regardless of context
let allOpen = 0, allClose = 0;
for (let i = 0; i < body.length; i++) {
  if (body[i] === '{') allOpen++;
  else if (body[i] === '}') allClose++;
}
console.log(`ALL { in body: ${allOpen}`);
console.log(`ALL } in body: ${allClose}`);

// Count non-string { and } (with proper string escaping)
let inStr = false;
let nsOpen = 0, nsClose = 0;
for (let i = 0; i < body.length; i++) {
  const ch = body[i];
  if (ch === '"') { inStr = !inStr; continue; }
  if (inStr) continue;
  if (ch === '{') nsOpen++;
  else if (ch === '}') nsClose++;
}
console.log(`\nNon-string { in body: ${nsOpen}`);
console.log(`Non-string } in body: ${nsClose}`);

// NOW: let's trace through and find WHERE the non-string counting diverges from ALL counting
// Find the first position where inStr is unexpectedly true
inStr = false;
let divergenceFound = false;
for (let i = 0; i < body.length; i++) {
  const ch = body[i];
  if (ch === '"') {
    if (!inStr) {
      // Opening quote - show context
      console.log(`\nQuote open at body[${i}]: ${body.substring(Math.max(0,i-20), i+30)}`);
    } else {
      // Check if this should be a closing quote
      const nextNonSpace = body.substring(i+1).match(/[^\s]/);
      const validClosers = [',', '\n', '}', ']', ')', ':'];
      const nextCh = nextNonSpace ? nextNonSpace[0] : 'EOF';
      if (!validClosers.includes(nextCh)) {
        console.log(`SUSPICIOUS quote close at body[${i}]: ...${body.substring(Math.max(0,i-20), i+30)}... next non-space: "${nextCh}"`);
      }
    }
    inStr = !inStr;
    continue;
  }
  if (!divergenceFound && ch === '{' && !inStr) {
    // console first 5 opening braces
  }
}
console.log(`\nFinal inStr state: ${inStr}`);
