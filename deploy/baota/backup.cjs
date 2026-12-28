'use strict'
const { DatabaseSync, backup } = require('node:sqlite')
const { existsSync } = require('node:fs')
const [source, target] = process.argv.slice(2)
async function snapshot() {
  if (!source || !target || existsSync(target)) throw Error('备份路径已存在或未指定')
  const db = new DatabaseSync(source, { readOnly: true })
  try { await backup(db, target) } finally { db.close() }
  const copy = new DatabaseSync(target, { readOnly: true })
  try {
    if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        !copy.prepare("SELECT 1 FROM settings WHERE name='identity'").get())
      throw Error('备份核验未通过')
  } finally { copy.close() }
}
snapshot().catch(() => { console.error('无法创建完整的 SQLite 快照，请检查服务和磁盘'); process.exitCode = 1 })
