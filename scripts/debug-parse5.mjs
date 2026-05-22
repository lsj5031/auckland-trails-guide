import fs from 'fs';

const source = fs.readFileSync('src/data.ts', 'utf8');

console.log('File length:', source.length);
console.log('First 60 chars:', JSON.stringify(source.substring(0, 60)));

const marker = 'export const TRAILS: Trail[] = [';
const start = source.indexOf(marker);
console.log('Marker at:', start);

const body = source.substring(start + marker.length);
console.log('Body length:', body.length);
console.log('Body first 30:', JSON.stringify(body.substring(0, 30)));

// Let's just try to match the first { and find its matching }
let i = 0;
// skip whitespace
while (i < body.length && ' \n\r\t'.includes(body[i])) i++;
console.log('After whitespace, char at', i, ':', JSON.stringify(body[i]));

if (body[i] === '{') {
  let depth = 0;
  const startIdx = i;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '{') {
      depth++;
      console.log(`  depth++ to ${depth} at i=${i}`);
    } else if (ch === '}') {
      depth--;
      console.log(`  depth-- to ${depth} at i=${i}`);
      if (depth === 0) {
        console.log('Found matching } at', i);
        const text = body.substring(startIdx, i + 1);
        console.log('Text length:', text.length);
        console.log('Text last 100:', JSON.stringify(text.substring(text.length - 100)));
        break;
      }
    } else if (ch === '"') {
      i++;
      while (i < body.length && body[i] !== '"') {
        if (body[i] === '\\') i++;
        i++;
      }
    }
    i++;
    if (i % 10000 === 0) console.log('  scanning... i=' + i);
    if (i >= body.length) { console.log('Reached end of body'); break; }
  }
}
