export type SQLiteBindValue = string | number | null | boolean | Uint8Array;
export interface DatabasePort {
 getAllAsync<T = Record<string, unknown>>(sql:string,...params:any[]):Promise<T[]>;
 getFirstAsync<T = Record<string, unknown>>(sql:string,...params:any[]):Promise<T|null>;
 runAsync(sql:string,...params:any[]):Promise<{changes:number;lastInsertRowId:number}>;
 execAsync(sql:string):Promise<void>;
 withExclusiveTransactionAsync(task:(tx:DatabasePort)=>Promise<void>):Promise<void>;
 serializeAsync():Promise<Uint8Array>;
}
export type SQLiteDatabase = DatabasePort;
export interface FileStore { read(path:string):Promise<Uint8Array|null>; writeAtomic(path:string,bytes:Uint8Array):Promise<void>; }
export interface SecretStore { get(key:string):Promise<string|null>; set(key:string,value:string):Promise<void>; remove(key:string):Promise<void>; }
export type HttpTransport = (url:string,init:RequestInit)=>Promise<Response>;
let uuid: () => string = () => globalThis.crypto.randomUUID();
export const randomUUID = () => uuid();
export function configureUUID(factory:()=>string) { uuid=factory; }
