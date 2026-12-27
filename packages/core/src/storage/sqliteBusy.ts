export function isSQLiteBusy(error: unknown) {
  return /SQLITE_(?:BUSY|LOCKED)|database[^\n]*(?:locked|blocked|busy)/i.test(String(error));
}
// Retry an individual atomic statement, never a partly-completed transaction.
export async function retrySQLiteBusy<T>(statement: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await statement(); }
    catch (error) {
      if (!isSQLiteBusy(error) || attempt >= 3) throw error;
      await new Promise(resolve => setTimeout(resolve, [30, 80, 150][attempt]));
    }
  }
}
