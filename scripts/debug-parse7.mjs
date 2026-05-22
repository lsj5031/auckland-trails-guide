import fs from 'fs';

const source = fs.readFileSync('src/data.ts', 'utf8');
const marker = 'export const TRAILS: Trail[] = [';
const start = source.indexOf(marker);
const body = source.substring(start + marker.length);

console.log('Body length:', body.length);
console.log('Last 50 chars of body:', JSON.stringify(body.substring(body.length - 50)));

// Count all { and } in body (inside and outside strings) to compare
let totalOpen = 0, totalClose = 0;
for (let i = 0; i < body.length; i++) {
  if (body[i] === '{') totalOpen++;
  else if (body[i] === '}') totalClose++;
}
console.log(`Total { in body: ${totalOpen}`);
console.log(`Total } in body: ${totalClose}`);
console.log(`Difference: ${totalOpen - totalClose}`);

// Now count only non-string { and }
let inStr = false;
let nonStrOpen = 0, nonStrClose = 0;
for (let i = 0; i < body.length; i++) {
  const ch = body[i];
  if (ch === '"') { inStr = !inStr; continue; }
  if (inStr) continue;
  if (ch === '{') nonStrOpen++;
  else if (ch === '}') nonStrClose++;
}
console.log(`\nNon-string { in body: ${nonStrOpen}`);
console.log(`Non-string } in body: ${nonStrClose}`);
console.log(`Difference: ${nonStrOpen - nonStrClose}`);

// Let me pay more attention - maybe some strings have { or }
// Find strings containing { or }
inStr = false;
let strStart = -1;
let stringsWithBraces = [];
for (let i = 0; i < source.length; i++) {
  const ch = source[i];
  if (ch === '"' && !inStr) { inStr = true; strStart = i; continue; }
  if (ch === '"' && inStr) {
    inStr = false;
    const str = source.substring(strStart + 1, i);
    if (str.includes('{') || str.includes('}')) {
      stringsWithBraces.push(str.substring(0, 100));
    }
    continue;
  }
}
console.log(`\nStrings containing braces: ${stringsWithBraces.length}`);
stringsWithBraces.forEach((s, i) => console.log(`  ${i+1}. ${s}`));
