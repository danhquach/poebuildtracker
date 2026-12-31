import schema from './datSchema.json';

/** One column of a .datc64 table, as in poe-tool-dev/dat-schema. */
export interface DatColumn { name: string | null; type: string; array?: boolean; interval?: boolean }
export type TableName = keyof typeof schema.tables;

// Bytes per field in a 64-bit table. Arrays are { count, offset }; foreign keys are { row, table }.
const SIZE: Record<string, number> = { bool: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4, enumrow: 4, string: 8, row: 8, foreignrow: 16 };
const ARRAY_SIZE = 16;
const NULL_KEY = 0xfefefefe;
const MAGIC = 0xbb;
const UTF16 = new TextDecoder('utf-16le');

export interface DatTable {
  rowCount: number;
  strings(column: string): string[];
  /** Row numbers in the referenced table; null where the row points nowhere. */
  keys(column: string): (number | null)[];
  bools(column: string): boolean[];
  ints(column: string): number[];
  /** How many entries each row's array holds. */
  counts(column: string): number[];
}

function columnSize(c: DatColumn): number {
  if (c.array) return ARRAY_SIZE;
  const size = SIZE[c.type];
  if (size === undefined) throw new Error(`unknown column type ${c.type}`);
  return c.interval ? size * 2 : size;
}

/** Where the variable-data section starts: 8 × 0xBB at a whole number of rows. */
function findBoundary(fixed: Uint8Array, rowCount: number): number {
  for (let i = fixed.indexOf(MAGIC); i !== -1; i = fixed.indexOf(MAGIC, i + 1)) {
    if (i + 8 > fixed.length) break;
    if (rowCount && i % rowCount) continue;
    let ok = true;
    for (let j = 1; j < 8; j++) if (fixed[i + j] !== MAGIC) { ok = false; break; }
    if (ok) return i;
  }
  throw new Error('not a .datc64 table');
}

/** Reads a .datc64 table. Throws when its row size differs from the schema (a game patch changed it). */
export function readDat(name: TableName, bytes: Uint8Array, columns: DatColumn[] = schema.tables[name]): DatTable {
  if (bytes.length < 12) throw new Error(`${name}: not a .datc64 table`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rowCount = view.getUint32(0, true);
  const boundary = findBoundary(bytes.subarray(4), rowCount);
  const rowLength = rowCount ? boundary / rowCount : 0;
  const varStart = 4 + boundary;

  const offsets = new Map<string, { offset: number; column: DatColumn }>();
  let total = 0;
  for (const c of columns) {
    if (c.name) offsets.set(c.name, { offset: total, column: c });
    total += columnSize(c);
  }
  if (rowCount && total !== rowLength) throw new Error(`${name}: rows are ${rowLength} bytes, schema says ${total}`);

  function column(col: string, types: string[], array = false): number {
    const found = offsets.get(col);
    if (!found || !!found.column.array !== array || found.column.interval || !types.includes(found.column.type)) {
      throw new Error(`${name}: no ${types.join('/')} column ${col}`);
    }
    return found.offset;
  }
  const each = <T>(offset: number, read: (at: number) => T): T[] =>
    Array.from({ length: rowCount }, (_, row) => read(4 + row * rowLength + offset));

  function stringAt(at: number): string {
    const start = varStart + view.getUint32(at, true);
    let end = start;
    while (end + 4 <= bytes.length && view.getUint32(end, true) !== 0) end += 2;
    if (end + 4 > bytes.length) throw new Error(`${name}: unterminated string`);
    return UTF16.decode(bytes.subarray(start, end));
  }

  return {
    rowCount,
    strings: (col) => each(column(col, ['string']), stringAt),
    keys: (col) => each(column(col, ['foreignrow', 'row']), (at) => {
      const row = view.getUint32(at, true);
      return row === NULL_KEY ? null : row;
    }),
    bools: (col) => each(column(col, ['bool']), (at) => bytes[at] !== 0),
    ints(col) {
      const at = column(col, ['u16', 'i32']);
      const u16 = offsets.get(col)!.column.type === 'u16';
      return each(at, (p) => (u16 ? view.getUint16(p, true) : view.getInt32(p, true)));
    },
    counts: (col) => each(column(col, ['foreignrow'], true), (at) => view.getUint32(at, true)),
  };
}
