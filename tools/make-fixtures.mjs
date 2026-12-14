// Builds the committed test fixtures from the git-ignored samples/ folder.
// Nothing personal may reach test/fixtures: the log keeps allow-listed line types only, character names
// become CharA/CharB/CharC, BuildPlanner paths are cut to the file name, and the script fails if any
// chat line, Windows path, OneDrive path or IP is left.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';

const root = new URL('..', import.meta.url).pathname;
const samples = `${root}samples/`;
const out = `${root}test/fixtures/`;
mkdirSync(out, { recursive: true });

function fail(msg) {
  console.error(`make-fixtures: ${msg}`);
  process.exit(1);
}

// --- PoB guide code: drop identity data (character/account hashes, per-item "Unique ID:" hashes), then re-encode. ---
// The character fixture (pob-sample-character.txt) is made up by hand, not built from a real character.
for (const [src, dst] of [['pob-guide-code.txt', 'pob-guide.txt']]) {
  const code = readFileSync(samples + src, 'utf8').trim();
  const xml = inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8');
  const clean = xml
    .replace(/^Unique ID: [0-9a-f]+\r?\n/gm, '')
    .replace(/ (lastCharacterHash|lastAccountHash|lastLeague|lastRealm)="[^"]*"/g, '');
  if (/Hash="|Unique ID:/.test(clean)) fail(`identity hash left in ${dst}`);
  const enc = deflateSync(Buffer.from(clean, 'utf8')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  writeFileSync(out + dst, enc + '\n');
}

// --- BuildPlanner guides: public guide exports, copied as-is. ---
for (const [zip, dir] of [['ed-contagion-0.5.5.zip', 'ed-contagion'], ['plants-oracle-0.5.5.zip', 'plants']]) {
  rmSync(out + dir, { recursive: true, force: true });
  mkdirSync(out + dir, { recursive: true });
  execFileSync('unzip', ['-q', '-j', samples + zip, '*.build', '-d', out + dir]);
  if (readdirSync(out + dir).length === 0) fail(`no .build files in ${zip}`);
}

// --- Client.txt: allow-listed lines only. ---
const PREFIX = /^\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d \d+ [0-9a-f]+ \[\w+ Client \d+\] /;
const ALLOW = [
  /^Generating level \d+ area "[^"]+"/,
  /^\[SCENE\] Set Source \[.+\]$/,
  /^: \S+ \(\w+\) is now level \d+$/,
  /^Successfully (un)?allocated passive skill id: \S+, name: .+$/,
  /^\[BuildPlanner\] Successfully loaded build 'file:.+'$/,
];
const kept = [];
for (const raw of readFileSync(samples + 'client-nochat.txt', 'utf8').split(/\r?\n/)) {
  const open = /^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d) \*+ LOG FILE OPENING \*+$/.exec(raw);
  if (open) {
    kept.push(`${open[1]} ***** LOG FILE OPENING *****`);
    continue;
  }
  const pre = PREFIX.exec(raw);
  if (!pre) continue;
  let rest = raw.slice(pre[0].length);
  if (!ALLOW.some((re) => re.test(rest))) continue;
  rest = rest.replace(/^(\[BuildPlanner\] Successfully loaded build 'file:)(.+)'$/, (_, a, p) => `${a}${p.split(/[\\/]/).pop()}'`);
  kept.push(pre[0] + rest);
}

// Characters → CharA, CharB, … with the most recently levelled first. No real name is written here.
const lastSeen = new Map();
kept.forEach((l, i) => {
  const m = /\] : (\S+) \(\w+\) is now level \d+$/.exec(l);
  if (m) lastSeen.set(m[1], i);
});
const aliases = new Map(
  [...lastSeen.entries()].sort((a, b) => b[1] - a[1]).map(([name], i) => [name, `Char${String.fromCharCode(65 + i)}`]),
);
const log = kept
  .map((l) => l.replace(/(\] : )(\S+)( \(\w+\) is now level \d+)$/, (_, a, n, b) => a + aliases.get(n) + b))
  .join('\n') + '\n';

const leaks = [
  [/OneDrive/i, 'OneDrive path'],
  [/Users[\\/]/i, 'Windows user path'],
  [/[A-Z]:[\\/]/, 'drive path'],
  [/\b\d{1,3}(\.\d{1,3}){3}\b/, 'IPv4 address'],
  [/\] [#$@&%]/, 'chat line'],
];
for (const [re, what] of leaks) if (re.test(log)) fail(`${what} left in client.txt`);
for (const name of aliases.keys()) if (log.includes(name)) fail('a real character name is left in client.txt');
writeFileSync(out + 'client.txt', log);
console.log(`client.txt: ${kept.length} lines, ${aliases.size} characters`);
