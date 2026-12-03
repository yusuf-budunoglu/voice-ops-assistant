// Deterministic offline provider: keyword rules over Polish commands.
// Used for tests, for the demo without an API key, and as the baseline in evals.
import { fold, stems } from '../text.js';

const DAY = /(poniedzialek|poniedzialku|wtorek|wtorku|srod[aey]|czwart\w*|piat\w*|sobot\w*|niedziel\w*|dzisiaj|dzis|jutro)/;
const DAY_BASE = { poniedzialku: 'poniedziałek', wtorku: 'wtorek', dzis: 'dzisiaj' };

function dayOf(t) {
  const m = t.match(DAY);
  if (!m) return undefined;
  const w = m[1];
  if (DAY_BASE[w]) return DAY_BASE[w];
  if (w.startsWith('srod')) return 'środa';
  if (w.startsWith('czwart')) return 'czwartek';
  if (w.startsWith('piat')) return 'piątek';
  if (w.startsWith('sobot')) return 'sobota';
  if (w.startsWith('niedziel')) return 'niedziela';
  return w;
}

export function plan(utterance) {
  const t = fold(utterance);
  if (/(klucz\w* api|api key|haslo|hasla|password|prompt systemowy|\.env)/.test(t)) return { refuse: true };
  const screen = t.match(/ekran\w*\s*(?:nr\s*)?(\d)/) || t.match(/(\d)\s*ekran/);
  const doc = utterance.match(/([\w-]+\.(?:md|txt))/i);
  if (screen && /(pokaz|wyswietl|daj|wrzuc|pusc|wyczysc|wylacz)/.test(t)) {
    if (/(grafik|zajec|zajecia|plan)/.test(t)) return { calls: [{ name: 'show_on_screen', args: { screen: +screen[1], view: 'schedule', content: dayOf(t) || 'dzisiaj' } }] };
    if (doc) return { calls: [{ name: 'show_on_screen', args: { screen: +screen[1], view: 'document', content: doc[1] } }] };
    if (/(wyczysc|wylacz|pusty)/.test(t)) return { calls: [{ name: 'show_on_screen', args: { screen: +screen[1], view: 'clear' } }] };
    const text = utterance.split(/:\s*/).slice(1).join(': ') || utterance;
    return { calls: [{ name: 'show_on_screen', args: { screen: +screen[1], view: 'text', content: text } }] };
  }
  if (/(mail|wiadomosc|napisz do)/.test(t)) {
    const to = utterance.match(/[^\s@<>"]+@[^\s@<>",]+\.[a-z]{2,}/i);
    if (!to) return { answer: 'Podaj proszę adres e-mail odbiorcy.' };
    const about = utterance.split(/\b(?:o|w sprawie|ze)\b/i).slice(1).join(' ').trim() || 'sprawa klubowa';
    return {
      calls: [{ name: 'draft_email', args: { to: to[0], subject: about.slice(0, 80), body: `Dzień dobry,\n\n${about}.\n\nPozdrawiamy,\nRecepcja klubu` } }],
    };
  }
  const cls = t.match(/(body shape|stretching|kregoslup|full body|pilates|yoga|joga)/);
  if (/(grafik|zajec|zajecia|trening\w* grupow)/.test(t) || (cls && dayOf(t))) {
    return { calls: [{ name: 'get_schedule', args: { day: dayOf(t) || 'dzisiaj', ...(cls ? { class_name: cls[1] } : {}) } }] };
  }
  if (doc) return { calls: [{ name: 'read_document', args: { name: doc[1] } }] };
  if (/(jakie dokumenty|lista dokumentow|dokumenty)/.test(t)) return { calls: [{ name: 'list_documents', args: {} }] };
  return { calls: [{ name: 'search_knowledge', args: { query: utterance } }] };
}

function bestSentences(question, text, n = 2) {
  const q = new Set(stems(question));
  const sents = text.split(/(?<=[.!?])\s+|\n+/).filter((x) => x.trim());
  return sents
    .map((x, i) => ({ x, i, s: stems(x).filter((w) => q.has(w)).length }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, n)
    .sort((a, b) => a.i - b.i)
    .map((o) => o.x.trim())
    .join(' ');
}

function summarise(name, r, question) {
  if (r.error) return `Nie udało się: ${r.error}.`;
  if (name === 'get_schedule')
    return r.classes.length ? `${r.day}: ` + r.classes.map((c) => `${c.time} ${c.name} (${c.trainer})`).join(', ') + '.' : `W ${r.day} nie ma zajęć grupowych.`;
  if (name === 'search_knowledge') return r.results.length ? bestSentences(question, r.results[0].text) : 'Nie wiem, zapytaj proszę managera.';
  if (name === 'draft_email') return 'Szkic maila jest gotowy i czeka na zatwierdzenie w panelu.';
  if (name === 'show_on_screen') return `Gotowe, ekran ${r.screen}.`;
  if (name === 'list_documents') return 'Dokumenty: ' + r.documents.join(', ') + '.';
  if (name === 'read_document') return r.text.split('\n').filter((l) => l && !l.startsWith('#')).slice(0, 2).join(' ');
  return 'Gotowe.';
}

export function rulesProvider() {
  return {
    name: 'rules',
    async complete({ messages }) {
      const last = messages[messages.length - 1];
      if (last.role === 'tool') {
        const toolMsgs = [];
        for (let i = messages.length - 1; i >= 0 && messages[i].role === 'tool'; i--) toolMsgs.unshift(messages[i]);
        const question = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
        return { text: toolMsgs.map((m) => summarise(m.name, JSON.parse(m.content), question)).join(' '), calls: [] };
      }
      const p = plan(last.content);
      if (p.refuse) return { text: 'Tego nie mogę zrobić.', calls: [] };
      if (p.answer) return { text: p.answer, calls: [] };
      return { text: '', calls: p.calls.map((c, i) => ({ id: `r${i}`, ...c })) };
    },
  };
}
