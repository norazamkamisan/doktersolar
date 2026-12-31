// Saves a change to one quotation in the shared data file.
//
// The file is read, changed and written back whole, so another device saving at the same moment
// could overwrite a customer's signature. Each save is therefore read back and repeated until it is there.
import { parseData } from './data-merge.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** `change(data)` returns { data, quote }. Returns the saved quotation. */
export async function saveQuoteChange({ read, write }, change, { pause = 700, tries = 4 } = {}) {
  const first = change(parseData(await read()));
  let { data, quote } = first;
  for (let i = 0; i < tries; i++) {
    await write(JSON.stringify(data));
    await wait(pause);
    const now = parseData(await read());
    const stored = (now.quotes ?? []).find((q) => q.id === quote.id);
    if (stored && stored.status === quote.status) return stored;
    // someone else's save removed it: put this quotation (and the project it won) back on top of theirs
    const won = quote.status === 'signed' && quote.kind === 'solar' ? data.projects.find((p) => p.id === quote.projectId) : null;
    data = {
      ...now,
      quotes: [...(now.quotes ?? []).filter((q) => q.id !== quote.id), quote],
      projects: won ? now.projects.map((p) => (p.id === won.id ? { ...p, status: won.status, updatedAt: new Date().toISOString() } : p)) : now.projects,
    };
  }
  throw new Error('Could not save just now. Please try again.');
}
