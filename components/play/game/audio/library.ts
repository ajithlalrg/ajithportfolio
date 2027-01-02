/**
 * The player's own songs, kept in this browser and nowhere else.
 *
 * The list (titles, lengths, sizes) and the files lie in two separate stores, so that showing the list never touches a
 * file. Where the browser has no store, or no room, the songs are held for this visit only and the list says so.
 */

const DB = "deadline-music";
const LIST = "songs";
const FILES = "files";
/** A store that has not answered by now is treated as missing: some browsers never answer at all. */
const PATIENCE = 4000;

export interface SongInfo {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  /** 0 when the file does not say */
  readonly seconds: number;
  /** in bytes */
  readonly size: number;
  /** the file's own name, to know it again */
  readonly file: string;
  readonly added: number;
}

export interface Library {
  readonly songs: readonly SongInfo[];
  /** what all of them weigh, in bytes */
  readonly bytes: number;
  /** how many of them are only here until the page closes */
  readonly loose: number;
  /** Reads the list, never the files. */
  load(): Promise<void>;
  add(file: Blob, info: SongInfo): Promise<"kept" | "loose">;
  /** The file itself, or null when the browser has thrown it away. */
  file(id: string): Promise<Blob | null>;
  remove(id: string): void;
  clear(): void;
  close(): void;
}

const answer = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
/** A write only counts once the whole of it is through: running out of room shows up here, not at the single request. */
const through = (t: IDBTransaction) =>
  new Promise<void>((ok, no) => {
    t.oncomplete = () => ok();
    t.onabort = () => no(t.error ?? new Error("the store gave up"));
    t.onerror = () => no(t.error);
  });

function openStore(): Promise<IDBDatabase | null> {
  return new Promise((done) => {
    let late = false;
    const give = (db: IDBDatabase | null) => {
      if (late) return db?.close();
      late = true;
      clearTimeout(timer);
      done(db);
    };
    const timer = setTimeout(() => give(null), PATIENCE);
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore(LIST, { keyPath: "id" });
        r.result.createObjectStore(FILES);
      };
      r.onsuccess = () => give(r.result);
      r.onerror = () => give(null);
    } catch {
      // no store in this browser, or one that private windows may not use
      give(null);
    }
  });
}

/** visitOnly: never open the store at all (the address option ?fresh). */
export function createLibrary(visitOnly: boolean): Library {
  let songs: SongInfo[] = [];
  const held = new Map<string, Blob>();
  let opening: Promise<IDBDatabase | null> | null = null;
  let closed = false;

  const store = () => {
    if (visitOnly || closed) return Promise.resolve(null);
    opening ??= openStore().then((db) => {
      if (!db) return null;
      // the browser may close it by itself, and another tab may want to change it: open it again when next needed
      const drop = () => {
        db.close();
        opening = null;
      };
      db.onclose = drop;
      db.onversionchange = drop;
      if (closed) drop();
      return closed ? null : db;
    });
    return opening;
  };
  /** Forgetting a song must never fail in the player's face: what cannot be deleted now is simply left. */
  const erase = async (run: (list: IDBObjectStore, files: IDBObjectStore) => void) => {
    try {
      const db = await store();
      if (!db) return;
      const t = db.transaction([LIST, FILES], "readwrite");
      run(t.objectStore(LIST), t.objectStore(FILES));
      await through(t);
    } catch {
      // as above
    }
  };

  return {
    get songs() {
      return songs;
    },
    get bytes() {
      let n = 0;
      for (const s of songs) n += s.size;
      return n;
    },
    get loose() {
      return held.size;
    },
    async load() {
      const db = await store();
      if (!db) return;
      const rows = await answer(db.transaction(LIST).objectStore(LIST).getAll() as IDBRequest<SongInfo[]>);
      rows.sort((a, b) => a.added - b.added);
      // songs may have been dropped on the game while the list was still on its way
      const known = new Set(rows.map((s) => s.id));
      songs = [...rows, ...songs.filter((s) => !known.has(s.id))];
    },
    async add(file, info) {
      const db = await store();
      let kept = false;
      if (db) {
        try {
          const t = db.transaction([LIST, FILES], "readwrite");
          t.objectStore(FILES).put(file, info.id);
          t.objectStore(LIST).put(info);
          await through(t);
          kept = true;
        } catch {
          // no room left, or a browser that cannot keep files: this visit only, then
        }
      }
      if (!kept) held.set(info.id, file);
      songs = [...songs, info];
      return kept ? "kept" : "loose";
    },
    async file(id) {
      const here = held.get(id);
      if (here) return here;
      const db = await store();
      if (!db) return null;
      const blob = await answer(db.transaction(FILES).objectStore(FILES).get(id) as IDBRequest<unknown>);
      return blob instanceof Blob ? blob : null;
    },
    remove(id) {
      songs = songs.filter((s) => s.id !== id);
      if (held.delete(id)) return;
      void erase((list, files) => {
        list.delete(id);
        files.delete(id);
      });
    },
    clear() {
      songs = [];
      held.clear();
      void erase((list, files) => {
        list.clear();
        files.clear();
      });
    },
    close() {
      closed = true;
      held.clear();
      void opening?.then((db) => db?.close());
      opening = null;
    },
  };
}
