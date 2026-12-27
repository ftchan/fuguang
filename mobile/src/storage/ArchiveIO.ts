import { Directory, File, FileMode, Paths, type FileHandle } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { Zip, ZipDeflate, ZipPassThrough, Unzip, UnzipInflate } from 'fflate';

export type ArchiveEntry = { name: string; bytes: Uint8Array } | { name: string; file: File };
const blockSize = 32 * 1024;
const yieldToUI = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** Incremental ZIP I/O without Worker/Blob APIs that are absent in Hermes. */
export async function writeArchive(target: File, entries: AsyncIterable<ArchiveEntry>) {
  const temporaryUri = `${target.uri}.${randomUUID()}.tmp`, temporary = new File(temporaryUri);
  let output: FileHandle | undefined, failure: Error | null = null, final = false, written = 0, expanded = 0;
  let chunks: Uint8Array[] = [];
  const zip = new Zip((error, chunk, done) => { if (error) failure = error; else { chunks.push(chunk); final = done; } });
  const flush = async () => {
    if (failure) throw failure;
    const pending = chunks; chunks = [];
    for (const chunk of pending) {
      written += chunk.length;
      if (written > 256 * 1024 * 1024) throw new Error('导出包超过 256MB，请拆分后导出');
      await output!.writeBytes(chunk);
    }
  };
  const names = new Set<string>();
  try {
    await temporary.write(new Uint8Array()); output = temporary.open(FileMode.Truncate);
    for await (const entry of entries) {
      if (names.has(entry.name)) throw new Error('导出包中存在重复文件名');
      names.add(entry.name);
      // Images are already compressed. Store them without a second deflate pass.
      const stream = 'file' in entry ? new ZipPassThrough(entry.name) : new ZipDeflate(entry.name, { level: 1 });
      zip.add(stream);
      let input: FileHandle | undefined;
      try {
        if ('file' in entry) input = entry.file.open(FileMode.ReadOnly);
        let offset = 0;
        for (;;) {
          const chunk = 'bytes' in entry ? entry.bytes.subarray(offset, offset + blockSize) : await input!.readBytes(blockSize);
          if (!chunk.length) break;
          offset += chunk.length; expanded += chunk.length;
          if (expanded > 512 * 1024 * 1024) throw new Error('导出内容超过 512MB，请拆分后导出');
          stream.push(chunk, false); await flush(); await yieldToUI();
        }
        stream.push(new Uint8Array(), true); await flush();
      } finally { input?.close(); }
    }
    zip.end(); await flush();
    if (!final) throw new Error('ZIP 文件未完整写入');
    output.close(); output = undefined;
    await temporary.move(target);
    return target;
  } finally {
    zip.terminate(); output?.close();
    const leftover = new File(temporaryUri); if (leftover.exists) leftover.delete();
  }
}

export interface ExtractOptions { maxCompressed: number; maxTotal: number; maxEntry: number; include(name: string): boolean }
/** Extract accepted entries to private cache, bounding live decoded data to input chunks. */
export async function extractArchive(source: File, options: ExtractOptions) {
  if (source.size > options.maxCompressed) throw new Error('ZIP 文件过大，请拆分后导入');
  const directory = new Directory(Paths.cache, `extract-${randomUUID()}`); directory.create({ intermediates: true });
  const files: Record<string, File> = {}, handles = new Set<FileHandle>();
  const names = new Set<string>(), incomplete = new Set<string>();
  let input: FileHandle | undefined, failure: Error | null = null, actualSize = 0, declaredSize = 0;
  const chunks: { handle: FileHandle; data: Uint8Array }[] = [];
  try {
    input = source.open(FileMode.ReadOnly);
    // Reject incomplete archives before any application data can be replaced.
    const tailSize = Math.min(source.size, 65557); input.offset = source.size - tailSize;
    const tail = await input.readBytes(tailSize), view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === tail.length) { end = i; break; }
    if (end < 0) throw new Error('ZIP 文件不完整或格式无效');
    const count = view.getUint16(end + 10, true);
    if (count === 65535 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true) || view.getUint16(end + 8, true) !== count) throw new Error('暂不支持分卷或 ZIP64 文件');
    if (view.getUint32(end + 12, true) + view.getUint32(end + 16, true) !== source.size - tailSize + end) throw new Error('ZIP 目录结构无效');
    const unzip = new Unzip(entry => {
      if (names.has(entry.name)) throw new Error('ZIP 中存在重复文件名');
      names.add(entry.name);
      declaredSize += entry.originalSize ?? 0;
      if ((entry.originalSize ?? 0) > options.maxEntry || declaredSize > options.maxTotal) throw new Error('ZIP 解压内容过大，请拆分后导入');
      if (!options.include(entry.name) || entry.name.endsWith('/')) { entry.terminate(); return; }
      const file = new File(directory, randomUUID()); file.create();
      const handle = file.open(FileMode.Truncate); handles.add(handle); files[entry.name] = file; incomplete.add(entry.name);
      let size = 0;
      entry.ondata = (error, data, final) => {
        if (error) { failure = error; return; }
        size += data.length; actualSize += data.length;
        if (size > options.maxEntry || actualSize > options.maxTotal) { failure = new Error('ZIP 解压内容过大，请拆分后导入'); entry.terminate(); return; }
        chunks.push({ handle, data });
        if (final) incomplete.delete(entry.name);
      };
      entry.start();
    });
    unzip.register(UnzipInflate);
    input.offset = 0;
    while (input.offset! < source.size) {
      const bytes = await input.readBytes(blockSize);
      if (!bytes.length) throw new Error('ZIP 读取中断');
      unzip.push(bytes, input.offset === source.size);
      if (failure) throw failure;
      while (chunks.length) { const chunk = chunks.shift()!; await chunk.handle.writeBytes(chunk.data); }
      await yieldToUI();
    }
    if (incomplete.size || names.size !== count) throw new Error('ZIP 文件内容不完整');
    for (const handle of handles) handle.close(); handles.clear();
    return { files, dispose: () => { if (directory.exists) directory.delete(); } };
  } catch (error) {
    for (const handle of handles) handle.close(); handles.clear();
    if (directory.exists) directory.delete();
    throw error;
  } finally { input?.close(); }
}
