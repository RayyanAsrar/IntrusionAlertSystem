// Assembles the documentation parts into one self-contained HTML file, and optionally prints it to PDF.
//   node docs/build.js            all parts      -> docs/project-documentation.html
//   node docs/build.js 1          one part only  -> docs/preview/part-01.html
//   add --pdf                     also print it with the Chrome already installed on this machine
// Plain Node, no packages. Code excerpts are written in the parts as  {{code:path:first-last}}  and copied from the
// real source files at build time, so they cannot drift from the code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { sequence, flow } from './diagrams.js';

const DOCS = import.meta.dirname;
const ROOT = path.resolve(DOCS, '..');

const CHAPTERS = [
  'Project overview', 'Technology choices', 'The four phases', 'Data model and API reference', 'Key workflows',
  'Event and photo pairing', 'The email alert pipeline', 'Arm and disarm in depth', 'Firmware code walkthrough',
  'Simulator and testing', 'File-by-file map', 'Security design', 'Install, configure and run', 'Status and limitations',
  'Questions a teacher might ask', 'Glossary', 'Presentation cheat sheet',
];

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function excerpt(file, first, last) {
  const base = path.basename(file);
  if (base === 'secrets.h' || (base.startsWith('.env') && base !== '.env.example')) throw new Error(`refusing to quote ${file}`);
  const full = path.resolve(ROOT, file);
  if (!full.startsWith(ROOT + path.sep)) throw new Error(`outside the repository: ${file}`);
  const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
  if (first < 1 || last > lines.length || first > last) throw new Error(`bad line range ${file}:${first}-${last}`);
  const picked = lines.slice(first - 1, last);
  const indent = Math.min(...picked.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
  return `<div class="excerpt"><div class="src">${file} (lines ${first}&ndash;${last})</div><pre><code>${escapeHtml(picked.map((l) => l.slice(indent)).join('\n'))}</code></pre></div>`;
}

const args = process.argv.slice(2);
const wantPdf = args.includes('--pdf');
const only = args.find((a) => /^\d+$/.test(a));

let files = fs.readdirSync(path.join(DOCS, 'parts')).filter((f) => f.endsWith('.html')).sort();
if (only) files = files.filter((f) => Number(f.split('-')[0]) === Number(only));
if (!files.length) throw new Error('no matching part files in docs/parts');

let diagrams = 0;
const body = files
  .map((f) => fs.readFileSync(path.join(DOCS, 'parts', f), 'utf8'))
  .join('\n')
  .replace(/<(seq|flow) caption="([^"]*)">([\s\S]*?)<\/\1>/g, (_, kind, caption, src) => (kind === 'seq' ? sequence : flow)(caption, src, `g${++diagrams}`))
  .replace(/\{\{code:([^:}]+):(\d+)-(\d+)\}\}/g, (_, file, a, b) => excerpt(file, Number(a), Number(b)));

// Contents: every planned chapter is listed; ones not written yet are marked.
const toc = CHAPTERS.map((title, i) => {
  const id = `s${i + 1}`;
  const chapter = body.match(new RegExp(`<section class="chapter[^"]*" id="${id}">([\\s\\S]*?)</section>`));
  if (!chapter) return `<li>${i + 1}. ${title} <span class="pending">(not in this file yet)</span></li>`;
  const subs = [...chapter[1].matchAll(/<h3 id="([^"]+)">([\s\S]*?)<\/h3>/g)].map(([, sub, text]) => `<li><a href="#${sub}">${text}</a></li>`);
  return `<li><a href="#${id}">${i + 1}. ${title}</a>${subs.length ? `<ol>${subs.join('')}</ol>` : ''}</li>`;
}).join('\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Smart Multi-Zone Intrusion &amp; Hazard Alert System: Project Documentation</title>
<style>
${fs.readFileSync(path.join(DOCS, 'style.css'), 'utf8')}
</style>
</head>
<body>
<header class="cover">
  <h1>Smart Multi-Zone Intrusion &amp; Hazard Alert System</h1>
  <p class="sub">Project documentation: first-semester university project</p>
  <p class="fill">Group members: ______________________________<br>Course: ______________________________<br>Teacher: ______________________________<br>Date: ______________________________</p>
</header>
<nav class="toc">
<h2>Contents</h2>
<ol>
${toc}
</ol>
</nav>
${body}
</body>
</html>
`;

const out = only
  ? path.join(DOCS, 'preview', `part-${String(only).padStart(2, '0')}.html`)
  : path.join(DOCS, 'project-documentation.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`wrote ${path.relative(ROOT, out)} (${files.length} part file(s))`);

if (wantPdf) {
  const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const pdf = out.replace(/\.html$/, '.pdf');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-chrome-')); // never touches your normal Chrome profile
  fs.rmSync(pdf, { force: true });
  try {
    execFileSync(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--no-pdf-header-footer',
      `--print-to-pdf=${pdf}`, pathToFileURL(out).href], { stdio: 'ignore', timeout: 120_000 });
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  if (!fs.existsSync(pdf)) throw new Error('Chrome finished but wrote no PDF');
  console.log(`wrote ${path.relative(ROOT, pdf)} (${Math.round(fs.statSync(pdf).size / 1024)} KB)`);
}
