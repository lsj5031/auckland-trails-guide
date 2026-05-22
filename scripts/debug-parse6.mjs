import fs from 'fs';

const source = fs.readFileSync('src/data.ts', 'utf8');

// Check if the string-skipping code has issues
// Let's trace every " character and see what's around it
let quotePositions = [];
for (let i = 0; i < source.length; i++) {
  if (source[i] === '"') {
    // Get context
    const before = source.substring(Math.max(0, i-30), i);
    const after = source.substring(i, Math.min(source.length, i+60));
    quotePositions.push({ i, before: before.trimEnd(), after: after.substring(0, 40) });
  }
}

console.log(`Found ${quotePositions.length} double-quote characters`);
console.log('First 5:');
quotePositions.slice(0, 5).forEach(q => console.log(`  i=${q.i}: ...${q.before} -> ${q.after}`));

console.log('\nLast 5:');
quotePositions.slice(-5).forEach(q => console.log(`  i=${q.i}: ...${q.before} -> ${q.after}`));

// Check if there are any { or } characters that coincide with non-string contexts
// Let's check the data near the TRAILS array
const marker = 'export const TRAILS: Trail[] = [';
const start = source.indexOf(marker);
const body = source.substring(start + marker.length);

// Scan body and print context around every " character in body
console.log('\n\nAll " in body:');
let bQuotePositions = [];
for (let i = 0; i < body.length; i++) {
  if (body[i] === '"') {
    bQuotePositions.push(i);
  }
}
console.log(`  ${bQuotePositions.length} quotes in body`);

// Check if paired correctly (even number)
console.log(`  Even number of quotes: ${bQuotePositions.length % 2 === 0}`);

// Check for { and } inside descriptions
console.log('\nChecking for stray { or } in body...');
let inStr = false;
let depth = 0;
let maxDepth = 0;
for (let i = 0; i < body.length; i++) {
  const ch = body[i];
  if (ch === '"') { inStr = !inStr; continue; }
  if (inStr) continue;
  if (ch === '{') depth++;
  else if (ch === '}') depth--;
  maxDepth = Math.max(maxDepth, depth);
}
console.log(`Final depth: ${depth}, max depth: ${maxDepth}`);
