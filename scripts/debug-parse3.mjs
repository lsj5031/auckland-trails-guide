import fs from 'fs';

const source = fs.readFileSync('src/data.ts', 'utf8');

const marker = 'export const TRAILS: Trail[] = [';
const start = source.indexOf(marker);
console.log('marker found at:', start);
if (start === -1) { console.log('MARKER NOT FOUND'); process.exit(1); }

const body = source.substring(start + marker.length);
console.log('body length:', body.length);
console.log('body first 50:', JSON.stringify(body.substring(0, 50)));

let i = 0, count = 0;
while (i < body.length) {
  while (i < body.length && ' \n\r\t,'.includes(body[i])) i++;
  if (i >= body.length) { console.log('reached end at i='+i); break; }
  if (body[i] !== '{') {
    console.log('unexpected char at i='+i+': ' + JSON.stringify(body[i]) + ' context:' + JSON.stringify(body.substring(Math.max(0,i-10),i+10)));
    break;
  }
  let braceDepth = 0, bracketDepth = 0, startIdx = i;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '{') braceDepth++;
    else if (ch === '}') {
      braceDepth--;
      if (braceDepth === 0 && bracketDepth === 0) { i++; count++; break; }
    }
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth--;
    else if (ch === '"') {
      i++;
      while (i < body.length && body[i] !== '"') { if (body[i] === '\\') i++; i++; }
    }
    i++;
  }
  if (count <= 3 || count % 10 === 0) console.log('found trail ' + count + ', i now at ' + i + ' of ' + body.length);
  i++;
}
console.log('total trails:', count);
