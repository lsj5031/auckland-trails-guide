import fs from 'fs';

const source = fs.readFileSync('src/data.ts', 'utf8');

const marker = 'export const TRAILS: Trail[] = [';
const start = source.indexOf(marker);
const body = source.substring(start + marker.length);

// Simpler approach: just track brace depth only, but skip strings
let i = 0, count = 0;
while (i < body.length) {
  while (i < body.length && ' \n\r\t,'.includes(body[i])) i++;
  if (i >= body.length || body[i] !== '{') break;
  
  let depth = 0;
  const startIdx = i;
  let found = false;
  
  while (i < body.length && !found) {
    const ch = body[i];
    if (ch === '"') {
      i++;
      while (i < body.length && body[i] !== '"') { 
        if (body[i] === '\\') i++; 
        i++; 
      }
      i++; // skip closing quote
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) { found = true; i++; break; }
    }
    i++;
  }
  
  if (found) {
    count++;
    if (count <= 2) {
      const text = body.substring(startIdx, i);
      const idMatch = text.match(/id:\s*"([^"]+)"/);
      console.log(`Trail ${count}: ${idMatch ? idMatch[1] : '???'}, length: ${text.length}`);
      const firstBracket = text.indexOf('[');
      const lastBracket = text.lastIndexOf(']');
      console.log(`  first [ at ${firstBracket}, last ] at ${lastBracket}`);
    }
  }
  i++;
}
console.log(`Total: ${count}`);
