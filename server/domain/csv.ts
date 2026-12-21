import { HttpError } from '../errors.ts';

export type CsvRow = { line: number; cells: string[] };

/** Reads CSV as spreadsheets write it: quoted cells, doubled quotes, line breaks inside quotes, either line ending. */
export function parseCsv(input: string): CsvRow[] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: CsvRow[] = [];
  let line = 1;
  let row: CsvRow = { line, cells: [] };
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.cells.push(cell);
    if (row.cells.length > 1 || row.cells[0].trim()) rows.push(row);
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ',') { row.cells.push(cell); cell = ''; } else if (c === '\n') { endRow(); row = { line, cells: [] }; } else if (c !== '\r') cell += c;
  }
  if (quoted) throw new HttpError(400, 'invalid_csv', `The quoted text starting on line ${row.line} is never closed.`);
  endRow();
  return rows;
}

export type ProductRow = { sku: string; name: string; description: string; category: string; price_cents: number; stock: number };
export const IMPORT_COLUMNS = ['sku', 'name', 'description', 'category', 'price', 'stock'];

/** Checks every row on its own, so one bad row does not stop the good ones. */
export function readProducts(rows: CsvRow[]) {
  const [header, ...body] = rows;
  const names = header?.cells.map((c) => c.trim().toLowerCase()) ?? [];
  const missing = IMPORT_COLUMNS.filter((c) => !names.includes(c));
  if (missing.length) throw new HttpError(400, 'missing_columns', `The first line must name these columns: ${missing.join(', ')}.`);
  const products: ProductRow[] = [];
  const errors: { line: number; message: string }[] = [];
  const seen = new Set<string>();
  for (const { line, cells } of body) {
    const get = (name: string) => (cells[names.indexOf(name)] ?? '').trim();
    const [sku, name, description, category, price, stock] = IMPORT_COLUMNS.map(get);
    const problem = cells.length !== names.length ? `Expected ${names.length} cells but found ${cells.length}.`
      : !sku || sku.length > 40 ? 'sku must be 1 to 40 characters.'
      : seen.has(sku) ? `sku ${sku} is in the file twice.`
      : !name || name.length > 200 ? 'name must be 1 to 200 characters.'
      : description.length > 2000 ? 'description must be at most 2000 characters.'
      : !category || category.length > 60 ? 'category must be 1 to 60 characters.'
      : !/^\d{1,5}(\.\d{1,2})?$/.test(price) || Number(price) === 0 ? 'price must be a dollar amount such as 12.50.'
      : !/^\d{1,6}$/.test(stock) ? 'stock must be a whole number.' : null;
    seen.add(sku);
    if (problem) errors.push({ line, message: problem });
    else products.push({ sku, name, description, category, price_cents: Math.round(Number(price) * 100), stock: Number(stock) });
  }
  return { products, errors };
}
