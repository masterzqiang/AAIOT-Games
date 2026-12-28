import { DatabaseSync } from 'node:sqlite'
import type { Collection, Documents, Store, Transaction } from '../store'

/** Only dispatch runs inside BEGIN. WeChat I/O happens in prepare, before the transaction. */
export function openStore(path: string, identity: string) {
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      PRAGMA busy_timeout=3000;
      PRAGMA journal_mode=DELETE;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (
        category TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(category,id)
      ) WITHOUT ROWID;
    `)
    db.prepare("INSERT OR IGNORE INTO settings VALUES ('identity',?)").run(identity)
    if (db.prepare("SELECT value FROM settings WHERE name='identity'").get()?.value !== identity)
      throw Error('数据库与 AppID 或赛事密钥不匹配，请恢复原配置')
    if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
      throw Error('赛事数据库完整性检查未通过')
  } catch (err) {
    db.close()
    throw err
  }
  const query = db.prepare('SELECT body FROM records WHERE category=? AND id=?')
  const legacy = db.prepare(`SELECT id,body FROM records
    WHERE category='admissions' AND json_extract(body,'$.indexed') IS NOT 1`)
  const save = db.prepare(`INSERT INTO records(category,id,body) VALUES(?,?,?)
    ON CONFLICT(category,id) DO UPDATE SET body=excluded.body`)
  const tx: Transaction = {
    *legacyAdmissions() {
      for (const row of legacy.iterate())
        yield [row.id as string, JSON.parse(row.body as string) as Documents['admissions']]
    },
    async get<K extends Collection>(name: K, key: string) {
      const row = query.get(name, key)
      return row ? JSON.parse(row.body as string) as Documents[K] : null
    },
    async put(name, key, value) {
      save.run(name, key, JSON.stringify(value))
    },
  }
  // One connection. Queue standalone reads too, so no caller sees an uncommitted change.
  let tail = Promise.resolve()
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const pending = tail.then(task)
    tail = pending.then(() => undefined, () => undefined)
    return pending
  }
  const store: Store = {
    get: (name, key) => serial(() => tx.get(name, key)),
    run: work => serial(async () => {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = await work(tx)
        db.exec('COMMIT')
        return result
      } catch (err) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw err
      }
    }),
  }
  return { store, close: async () => { await tail; db.close() } }
}
