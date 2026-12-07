// Row IDs for the local database. A v4-shaped UUID from Math.random is enough
// for device-local rows; the sync layer (Fase 1.1) keeps using them as keys.
export function newId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
