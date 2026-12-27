// Model SDK 58's asynchronous I/O and move() updating the source object's URI.
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export const files = new Map<string, Uint8Array>();
export const shares: string[] = [];
export const picked: { value: any } = { value: { canceled: true } };
export const faults = { write: false, copy: false, move: false };
export const FileMode = { ReadOnly: 'r', Truncate: 'wt' };
export const Paths = { document: 'file:///documents', cache: 'file:///cache' };
const uri = (parts: any[]) => parts.map(part => typeof part === 'string' ? part : part.uri).reduce((path, part) => path ? path.replace(/\/$/, '') + '/' + part.replace(/^\//, '') : part, '');
const pause = () => new Promise(resolve => setTimeout(resolve, 2));
export class File {
  uri: string;
  constructor(...parts: any[]) { this.uri = uri(parts); }
  get exists() { return files.has(this.uri); }
  get name() { return this.uri.split('/').at(-1)!; }
  get size() { return files.get(this.uri)?.length ?? 0; }
  create() { if (this.exists) throw new Error('file already exists'); files.set(this.uri, new Uint8Array()); }
  open(mode = 'r') {
    if (!this.exists) throw new Error('missing file');
    const file = this; let closed = false;
    if (mode === 'wt') files.set(this.uri, new Uint8Array());
    return {
      offset: 0 as number | null,
      get size() { return closed ? null : file.size; },
      async readBytes(length: number) { await pause(); if (closed) throw new Error('closed'); const bytes = (await file.bytes()).slice(this.offset!, this.offset! + length); this.offset! += bytes.length; return bytes; },
      async writeBytes(bytes: Uint8Array) { await pause(); if (closed) throw new Error('closed'); if (faults.write) throw new Error('disk full'); const previous = await file.bytes(); const next = new Uint8Array(Math.max(previous.length, this.offset! + bytes.length)); next.set(previous); next.set(bytes, this.offset!); files.set(file.uri, next); this.offset! += bytes.length; },
      close() { closed = true; this.offset = null; },
    };
  }
  async bytes() { if (!this.exists) throw new Error('missing file'); return files.get(this.uri)!; }
  async base64() { return Buffer.from(await this.bytes()).toString('base64'); }
  async write(value: string | Uint8Array) { await pause(); if (faults.write) throw new Error('disk full'); files.set(this.uri, typeof value === 'string' ? new TextEncoder().encode(value) : value); }
  async copy(target: File) { await pause(); if (faults.copy) throw new Error('copy failed'); files.set(target.uri, new Uint8Array(await this.bytes())); }
  async move(target: File) { await pause(); if (faults.move) throw new Error('move failed'); files.set(target.uri, await this.bytes()); files.delete(this.uri); this.uri = target.uri; }
  delete() { files.delete(this.uri); }
}
export class Directory {
  uri: string;
  constructor(...parts: any[]) { this.uri = uri(parts); }
  create() {}
  get exists() { return true; }
  delete() { for (const path of files.keys()) if (path.startsWith(`${this.uri}/`)) files.delete(path); }
  list() { return [...files.keys()].filter(path => path.startsWith(`${this.uri}/`)).map(path => new File(path)); }
}
export { randomUUID };
export const CryptoDigestAlgorithm = { SHA256: 'sha256' };
export async function digest(_: string, bytes: Uint8Array | ArrayBuffer) {
  const data = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
  return Uint8Array.from(createHash('sha256').update(data).digest()).buffer;
}
export const SaveFormat = { JPEG: 'jpeg' };
export async function manipulateAsync(source: string) {
  const file = new File(Paths.cache, `${randomUUID()}.jpg`);
  await file.write(await new File(source).bytes());
  return { uri: file.uri };
}
export async function isAvailableAsync() { return true; }
export async function shareAsync(path: string) { if (!files.has(path)) throw new Error('shared before write finished'); shares.push(path); }
export async function getDocumentAsync() { return picked.value; }
export async function printToFileAsync() { throw new Error('PDF printing is not a file-I/O unit test'); }
class SQLite {
  raw: DatabaseSync;
  constructor(path = ':memory:', private temporary?: string) { this.raw = new DatabaseSync(path); }
  async execAsync(sql: string) { this.raw.exec(sql); }
  async runAsync(sql: string, ...args: any[]) { return this.raw.prepare(sql).run(...args); }
  async getFirstAsync(sql: string, ...args: any[]) { return this.raw.prepare(sql).get(...args) ?? null; }
  async getAllAsync(sql: string, ...args: any[]) { return this.raw.prepare(sql).all(...args); }
  async withExclusiveTransactionAsync(action: (db: SQLite) => Promise<void>) { this.raw.exec('BEGIN IMMEDIATE'); try { await action(this); this.raw.exec('COMMIT'); } catch (error) { this.raw.exec('ROLLBACK'); throw error; } }
  async serializeAsync() { const directory = await mkdtemp(join(tmpdir(), 'shiye-serialize-')); try { const path = join(directory, 'snapshot.db'); await backup(this.raw, path); return new Uint8Array(await readFile(path)); } finally { await rm(directory, { recursive: true, force: true }); } }
  async closeAsync() { this.raw.close(); if (this.temporary) await rm(this.temporary, { recursive: true, force: true }); }
}
export function makeSQLite() { return new SQLite(); }
export async function deserializeDatabaseAsync(bytes: Uint8Array) { const directory = await mkdtemp(join(tmpdir(), 'shiye-deserialize-')); try { const path = join(directory, 'restore.db'); await writeFile(path, bytes); return new SQLite(path, directory); } catch (error) { await rm(directory, { recursive: true, force: true }); throw error; } }
export function reset() { Paths.document = 'file:///documents'; Paths.cache = 'file:///cache'; files.clear(); secureItems.clear(); shares.length = 0; faults.write = faults.copy = faults.move = false; picked.value = { canceled: true }; }

export const fetch = globalThis.fetch;
export const secureItems = new Map<string, string>();
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0;
export async function getItemAsync(key: string) { return secureItems.get(key) ?? null; }
export async function setItemAsync(key: string, value: string) { secureItems.set(key, value); }
export async function deleteItemAsync(key: string) { secureItems.delete(key); }
