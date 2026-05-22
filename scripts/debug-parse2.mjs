import fs from 'fs';

const source = fs.readFileSync('src/data.ts.bak', 'utf8');

// Find the TRAILS array bounds
const arrayStart = source.indexOf('export const TRAILS: Trail[] = [');
const contentAfter = source.substring(arrayStart);
const trailStartStr = '= [';
const listStart = contentAfter.indexOf(trailStartStr) + trailStartStr.length;

console.log('Array starts at offset:', arrayStart);
console.log('List starts at char:', listStart);
console.log('Content after list start (first 200):', contentAfter.substring(listStart, listStart + 200));
console.log('---');

// Check what's at the list start position
const fragment = contentAfter.substring(listStart, listStart + 50);
console.log('Fragment at list start:', JSON.stringify(fragment));

let i = listStart;
let trailCount = 0;

while (i < contentAfter.length) {
  // Skip whitespace and commas
  const before = i;
  while (i < contentAfter.length && (contentAfter[i] === ' ' || contentAfter[i] === '\n' || contentAfter[i] === '\r' || contentAfter[i] === '\t' || contentAfter[i] === ',')) i++;
  
  if (i >= contentAfter.length) break;
  
  if (contentAfter[i] !== '{') {
    console.log(`Expected '{' at pos ${i}, got '${contentAfter[i]}' (code ${contentAfter.charCodeAt(i)})`);
    console.log('Context:', JSON.stringify(contentAfter.substring(Math.max(0,i-20), i+20)));
    break;
  }
  
  // Found a trail object
  let braceCount = 0;
  let start = i;
  while (i < contentAfter.length) {
    const ch = contentAfter[i];
    if (ch === '{') braceCount++;
    else if (ch === '}') {
      braceCount--;
      if (braceCount === 0) {
        i++; // consume }
        trailCount++;
        break;
      }
    }
    i++;
  }
  i++;
  
  if (trailCount === 1) {
    const trailText = contentAfter.substring(start, i);
    console.log(`First trail text (${trailText.length} chars):`);
    console.log(trailText.substring(0, 500));
    console.log('...');
    console.log(trailText.substring(trailText.length - 200));
  }
}

console.log(`\nTotal trails found: ${trailCount}`);
