// Small BM25 index over markdown files, split into sections by heading.
import { readdirSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { stems } from './text.js';

export function loadSections(dir) {
  const out = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const text = readFileSync(join(dir, f), 'utf8');
    let title = basename(f, '.md');
    let buf = [];
    const flush = () => {
      const body = buf.join('\n').trim();
      if (body) out.push({ source: f, title, text: body });
      buf = [];
    };
    for (const line of text.split(/\r?\n/)) {
      const h = line.match(/^#{1,3}\s+(.*)/);
      if (h) {
        flush();
        title = h[1].trim();
      } else buf.push(line);
    }
    flush();
  }
  return out;
}

export class Index {
  constructor(sections, { k1 = 1.4, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.docs = sections.map((s) => {
      const terms = stems(s.title + ' ' + s.title + ' ' + s.text);
      const tf = new Map();
      for (const t of terms) tf.set(t, (tf.get(t) || 0) + 1);
      return { ...s, tf, len: terms.length };
    });
    this.avg = this.docs.reduce((a, d) => a + d.len, 0) / Math.max(1, this.docs.length);
    this.df = new Map();
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
  }

  search(query, limit = 3) {
    const q = [...new Set(stems(query))];
    const N = this.docs.length;
    const scored = this.docs.map((d) => {
      let s = 0;
      for (const t of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const n = this.df.get(t);
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        s += (idf * f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avg));
      }
      return { score: s, d };
    });
    return scored
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ score, d }) => ({ source: d.source, title: d.title, text: d.text, score: +score.toFixed(3) }));
  }
}
