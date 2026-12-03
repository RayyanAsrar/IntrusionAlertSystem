// Tiny inline-SVG generators used by build.js, so sequence and flow diagrams print without any library.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function wrap(text, max) {
  const lines = [''];
  for (const w of text.split(' ')) {
    const cur = lines[lines.length - 1];
    if (cur && (cur + ' ' + w).length > max) lines.push(w);
    else lines[lines.length - 1] = cur ? `${cur} ${w}` : w;
  }
  return lines;
}

const textBlock = (lines, x, y, extra = '') =>
  lines.map((l, i) => `<text x="${x}" y="${y + i * 15}" text-anchor="middle" font-size="12" ${extra}>${esc(l)}</text>`).join('');

const figure = (caption, h, id, inner) =>
  `<figure><svg viewBox="0 0 760 ${h}" role="img" aria-label="${esc(caption)}"><defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs>${inner}</svg><figcaption>${esc(caption)}</figcaption></figure>`;

// First line: actors separated by |.  "A > B: text" request (numbered), "A >> B: text" reply or push (dashed, numbered),
// "A: text" something A does itself,  "= text" a divider across the diagram.
export function sequence(caption, source, id) {
  const lines = source.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const actors = lines.shift().split('|').map((s) => s.trim());
  const col = 760 / actors.length;
  const x = (name) => {
    const i = actors.indexOf(name.trim());
    if (i < 0) throw new Error(`unknown actor "${name}" in diagram "${caption}"`);
    return col * i + col / 2;
  };
  const clamp = (c, half) => Math.min(756 - half, Math.max(4 + half, c));
  let y = 48;
  let n = 0;
  let body = '';
  for (const line of lines) {
    let m;
    if (line.startsWith('= ')) {
      body += `<rect x="4" y="${y}" width="752" height="20" fill="#ececec" stroke="#000" stroke-width="0.5"/>${textBlock([line.slice(2)], 380, y + 14, 'font-weight="700"')}`;
      y += 30;
    } else if ((m = line.match(/^(.+?) (>>|>) (.+?): (.*)$/))) {
      const [, from, kind, to, label] = m;
      const a = x(from);
      const b = x(to);
      const text = wrap(`${++n}. ${label}`, Math.max(30, Math.floor(Math.abs(b - a) / 6.2)));
      const half = Math.max(...text.map((t) => t.length)) * 3;
      body += textBlock(text, clamp((a + b) / 2, half), y + 12, 'stroke="#fff" stroke-width="4" paint-order="stroke"');
      y += text.length * 15 + 5;
      body += `<path d="M${a} ${y}H${b}" stroke="#000" stroke-width="1.4" ${kind === '>>' ? 'stroke-dasharray="6 4"' : ''} marker-end="url(#${id})"/>`;
      y += 12;
    } else if ((m = line.match(/^(.+?): (.*)$/))) {
      const text = wrap(m[2], Math.max(22, Math.floor(col / 6)));
      const w = Math.max(...text.map((t) => t.length)) * 6.1 + 14;
      const c = clamp(x(m[1]), w / 2);
      const h = text.length * 15 + 8;
      body += `<rect x="${c - w / 2}" y="${y}" width="${w}" height="${h}" rx="4" fill="#fff" stroke="#000"/>${textBlock(text, c, y + 15)}`;
      y += h + 10;
    } else throw new Error(`cannot read diagram line: ${line}`);
  }
  const head = actors.map((a) => `<path d="M${x(a)} 30V${y}" stroke="#777" stroke-dasharray="3 4"/><rect x="${x(a) - Math.min(70, col / 2 - 5)}" y="4" width="${Math.min(140, col - 10)}" height="26" rx="5" fill="#fff" stroke="#000" stroke-width="1.8"/>${textBlock([a], x(a), 21, 'font-weight="700"')}`).join('');
  return figure(caption, y + 6, id, head + body);
}

// One box per line, top to bottom.  "? question | answer: outcome" is a check: that answer leaves to the side box,
// the other answer carries on downward.
export function flow(caption, source, id) {
  const lines = source.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let y = 4;
  let body = '';
  lines.forEach((line, i) => {
    const check = line.match(/^\? (.*?) \| (\w+): (.*)$/);
    const main = wrap(check ? check[1] : line, 52);
    const side = check ? wrap(check[3], 36) : [];
    const h = Math.max(main.length, side.length) * 15 + 12;
    body += `<rect x="20" y="${y}" width="380" height="${h}" rx="${check ? 14 : 4}" fill="#fff" stroke="#000" stroke-width="${check ? 2.2 : 1.2}"/>${textBlock(main, 210, y + h / 2 - (main.length - 1) * 7.5 + 4)}`;
    if (check) {
      body += `<path d="M400 ${y + h / 2}H480" stroke="#000" stroke-width="1.4" marker-end="url(#${id})"/>${textBlock([check[2]], 440, y + h / 2 - 5)}<rect x="480" y="${y}" width="270" height="${h}" rx="4" fill="#fff" stroke="#000" stroke-dasharray="5 3"/>${textBlock(side, 615, y + h / 2 - (side.length - 1) * 7.5 + 4)}`;
    }
    y += h;
    if (i < lines.length - 1) {
      body += `<path d="M210 ${y}V${y + 20}" stroke="#000" stroke-width="1.4" marker-end="url(#${id})"/>`;
      if (check) body += `<text x="220" y="${y + 14}" font-size="12">${check[2] === 'no' ? 'yes' : 'no'}</text>`;
      y += 20;
    }
  });
  return figure(caption, y + 4, id, body);
}
