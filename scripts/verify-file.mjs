import fs from 'fs';

// Verify generated-trails.ts since all trails now live there.
const source = fs.readFileSync('src/generated-trails.ts', 'utf8');

const openBraces = (source.match(/\{/g)||[]).length;
const closeBraces = (source.match(/\}/g)||[]).length;
const openBrackets = (source.match(/\[/g)||[]).length;
const closeBrackets = (source.match(/\]/g)||[]).length;

console.log('Braces: {=' + openBraces + ' }=' + closeBraces + ' (balance: ' + (openBraces - closeBraces) + ')');
console.log('Brackets: [=' + openBrackets + ' ]=' + closeBrackets + ' (balance: ' + (openBrackets - closeBrackets) + ')');

const idMatches = source.match(/id:\s*"/g);
console.log('Trail count: ' + (idMatches ? idMatches.length : 0));

const pathMatches = source.match(/path:\s*\[/g);
const elevMatches = source.match(/elevationProfile:\s*\[/g);
console.log('With path: ' + (pathMatches ? pathMatches.length : 0) + ', with elevationProfile: ' + (elevMatches ? elevMatches.length : 0));

// Show first trail elevation profile
const epStart = source.indexOf('elevationProfile: [');
const epContent = source.substring(epStart, epStart + 500);
const endBracket = epContent.indexOf(']') + 1;
console.log('\nFirst trail elevation profile:\n' + epContent.substring(0, Math.min(endBracket + 5, 500)));
