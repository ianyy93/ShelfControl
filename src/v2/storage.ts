import { upgradeSample, type Edit, type State } from "./domain";
import { sample } from "./sample";
// Re-read inside the exclusive transaction. Never persist a rendered snapshot.
export function transact(edit?: Edit): Promise<State> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("shelf-synthetic-v2", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("sample");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction("sample", "readwrite"),
        store = tx.objectStore("sample"),
        read = store.get(1);
      let next: State;
      read.onsuccess = () => {
        try {
          const current = read.result ? upgradeSample(read.result) : sample;
          for (const i of sample.items.slice(-2))
            if (!current.items.some((x) => x.id === i.id || x.name === i.name))
              current.items.push(structuredClone(i));
          // Restore only explicitly prepared fixtures in older local demos.
          for (const fixture of sample.items.flatMap((i) =>
            i.batches.filter((b) => b.prepared),
          )) {
            const batch = current.items
              .flatMap((i) => i.batches)
              .find((b) => b.id === fixture.id && !b.purchaseId && !b.legacy);
            if (batch) batch.prepared ??= true;
          }
          next = edit ? edit(current) : current;
          if (edit) store.put(next, 1);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve(next);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
