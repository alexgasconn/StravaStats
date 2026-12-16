const SHEET_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQHBxexfNwpTBj3uAfTsa-3Y3ZUK7d88pfQBroQdkVtHHABVCvoWVsQdim3MtbQjOCgGukDvqiO3hOB/pub?output=csv';

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (char === '\r' && text[i + 1] === '\n') i++;
    } else cell += char;
  }
  if (quoted) throw new Error('Weight sheet contains invalid CSV');
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

function parseDate(value) {
  const match = value.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return null;
  return date.toISOString().slice(0, 10);
}

export function parseWeightSheet(csv) {
  const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
  const header = (rows.shift() || []).map(value => value.trim().toLowerCase());
  const dateIndex = header.findIndex(value => ['dia', 'día', 'fecha', 'date'].includes(value));
  const weightIndex = header.findIndex(value => ['pes', 'peso', 'weight'].includes(value));
  if (dateIndex < 0 || weightIndex < 0) throw new Error('Weight sheet is missing date or weight columns');
  const entries = [];
  for (const row of rows) {
    const raw = (row[weightIndex] || '').trim().replace(',', '.');
    if (!raw) continue;
    const date = parseDate(row[dateIndex] || '');
    const weight = /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN;
    if (!date || !Number.isFinite(weight) || weight <= 0) {
      throw new Error('Weight sheet contains an invalid date or weight');
    }
    entries.push({ date, weight });
  }
  entries.sort((a, b) => a.date.localeCompare(b.date));
  return entries;
}

export async function fetchWeightSheet(fetcher = fetch) {
  const response = await fetcher(SHEET_URL, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Weight sheet: HTTP ${response.status}`);
  const csv = await response.text();
  if (csv.length > 2 * 1024 * 1024) throw new Error('Weight sheet is too large');
  return { entries: parseWeightSheet(csv) };
}
