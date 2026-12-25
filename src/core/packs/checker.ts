import type { Box, PackIssue, Point } from './types.ts';

export type Json = Record<string, unknown>;

export const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const show = (value: unknown): string => (value === undefined ? 'đang để trống' : `đang là ${JSON.stringify(value)?.slice(0, 60)}`);

/** Where an issue is reported: the pack folder and the file inside packs/. */
export interface Place { dir: string; path: string }

/** Reads loosely typed JSON, returning safe defaults and recording an issue for everything that is wrong. */
export class Checker {
  readonly issues: PackIssue[];
  private readonly locate: (path: string) => Place;

  /** `locate` overrides the place for data merged from several files. */
  constructor(dir: string, path: string, issues: PackIssue[], locate: (path: string) => Place = () => ({ dir, path })) {
    this.issues = issues;
    this.locate = locate;
  }

  private report(level: PackIssue['level'], path: string, message: string): void {
    const place = this.locate(path);
    this.issues.push({ pack: place.dir, file: `packs/${place.path}`, path, message, level });
  }

  error(path: string, message: string): void {
    this.report('error', path, message);
  }

  warn(path: string, message: string): void {
    this.report('warning', path, message);
  }

  parse(text: string | null): Json | null {
    if (text === null) {
      this.error('', 'Không tìm thấy file này.');
      return null;
    }
    try {
      // Editors on Windows may add a byte order mark; Vietnamese text may arrive decomposed.
      const value: unknown = JSON.parse(text.replace(/^\uFEFF/, '').normalize('NFC'));
      if (isRecord(value)) return value;
      this.error('', 'File phải chứa một đối tượng JSON { … }.');
      return null;
    } catch (cause) {
      this.error('', `JSON viết sai: ${cause instanceof Error ? cause.message : String(cause)}`);
      return null;
    }
  }

  text(value: unknown, path: string): string {
    if (typeof value === 'string' && value.trim()) return value;
    this.error(path, `Cần một chuỗi chữ, ${show(value)}.`);
    return '';
  }

  number(value: unknown, path: string): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    this.error(path, `Cần một số, ${show(value)}.`);
    return 0;
  }

  positive(value: unknown, path: string): number {
    const number = this.number(value, path);
    if (typeof value === 'number' && number <= 0) this.error(path, `Cần số lớn hơn 0, ${show(value)}.`);
    return number;
  }

  /** A number that may be 0 but not negative. */
  amount(value: unknown, path: string): number {
    const number = this.number(value, path);
    if (number < 0) this.error(path, `Cần số từ 0 trở lên, ${show(value)}.`);
    return number;
  }

  yesNo(value: unknown, path: string): boolean {
    if (typeof value === 'boolean') return value;
    this.error(path, `Cần true hoặc false, ${show(value)}.`);
    return false;
  }

  integer(value: unknown, path: string, min: number, max: number): number {
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) return value;
    this.error(path, `Cần số nguyên từ ${min} tới ${max}, ${show(value)}.`);
    return min;
  }

  id(value: unknown, path: string): string {
    if (typeof value === 'string' && ID_PATTERN.test(value)) return value;
    this.error(path, `Mã chỉ gồm chữ thường không dấu, số và dấu "-", ${show(value)}.`);
    return '';
  }

  color(value: unknown, path: string): string {
    if (typeof value === 'string' && COLOR_PATTERN.test(value)) return value.toLowerCase();
    this.error(path, `Cần màu dạng #rrggbb, ${show(value)}.`);
    return '#000000';
  }

  oneOf<T extends string>(value: unknown, path: string, options: readonly T[]): T {
    const found = options.find((option) => option === value);
    if (found !== undefined) return found;
    this.error(path, `Cần một trong: ${options.join(', ')}; ${show(value)}.`);
    return options[0] as T;
  }

  record(value: unknown, path: string): Json {
    if (isRecord(value)) return value;
    this.error(path, `Cần một đối tượng { … }, ${show(value)}.`);
    return {};
  }

  list<T>(value: unknown, path: string, read: (item: unknown, path: string) => T): T[] {
    if (Array.isArray(value)) return value.map((item, index) => read(item, `${path}[${index}]`));
    this.error(path, `Cần một danh sách [ … ], ${show(value)}.`);
    return [];
  }

  dictionary<T>(value: unknown, path: string, read: (item: unknown, path: string) => T): Record<string, T> {
    return Object.fromEntries(Object.entries(this.record(value, path)).map(([key, item]) => [key, read(item, path ? `${path}.${key}` : key)]));
  }

  private numbers(value: unknown, path: string, count: number): number[] {
    if (Array.isArray(value) && value.length === count && value.every((n) => typeof n === 'number' && Number.isFinite(n))) return value;
    this.error(path, `Cần danh sách ${count} số, ${show(value)}.`);
    return Array.from({ length: count }, () => 0);
  }

  point(value: unknown, path: string): Point {
    return this.numbers(value, path, 2) as Point;
  }

  triple(value: unknown, path: string): [number, number, number] {
    return this.numbers(value, path, 3) as [number, number, number];
  }

  box(value: unknown, path: string): Box {
    const known = this.issues.length;
    const box = this.numbers(value, path, 4) as Box;
    if (this.issues.length > known) return box;
    if (box[2] <= box[0] || box[3] <= box[1]) this.error(path, 'Khung phải theo thứ tự [trái, trên, phải, dưới] và có kích thước lớn hơn 0.');
    return box;
  }

  /** Reports every repeated value of a field. */
  unique<T>(items: T[], pick: (item: T) => string | number, path: (index: number) => string): void {
    const seen = new Set<string | number>();
    items.forEach((item, index) => {
      const value = pick(item);
      if (seen.has(value)) this.error(path(index), `Bị trùng: ${JSON.stringify(value)} đã dùng ở trên.`);
      seen.add(value);
    });
  }

  known(value: string, options: ReadonlySet<string>, path: string, what: string): void {
    if (value && !options.has(value)) this.error(path, `Không có ${what} "${value}".`);
  }
}
