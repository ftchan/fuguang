import { ObjectCodec } from '@yumo/sync-core/ObjectCodec.ts';
import { SQLiteSyncStore as SharedStore } from '@yumo/sync-core/SQLiteSyncStore.ts';
import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { isEditing } from '../editor/editingActivity';
import type { DocumentRepository } from '../storage/DocumentRepository';
export class SQLiteSyncStore extends SharedStore {
 constructor(repo:DocumentRepository,target:string) { super(repo,target,{
  async read(path) { const f=new File(Paths.document,path);return f.exists?f.bytes():null; },
  async writeAtomic(path,bytes) { const dir=new Directory(Paths.document,'assets');dir.create({idempotent:true,intermediates:true});const uri=new File(dir,`${randomUUID()}.tmp`).uri;try {const temp=new File(uri);await temp.write(bytes);await temp.move(new File(Paths.document,path),{overwrite:true});}finally{const f=new File(uri);if(f.exists)f.delete();} }
 },isEditing,target.endsWith(":objects-v3") ? new ObjectCodec(repo.db,target) : undefined, true); }
}
