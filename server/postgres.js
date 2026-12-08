"use strict";
const { Pool } = require("pg");
const { isDeepStrictEqual } = require("node:util");

function openPostgres(connectionString) {
  const pool = new Pool({
    connectionString,
    max: 8,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
  });
  pool.on("error", (error) => console.error("PostgreSQL bağlantısı kesildi:", error.code || error.name));

  async function read(client = pool, forUpdate = false) {
    const result = await client.query(
      forUpdate
        ? "SELECT document FROM crm_state WHERE id = 1 FOR UPDATE"
        : "SELECT document FROM crm_state WHERE id = 1",
    );
    if (!result.rowCount) throw new Error("PostgreSQL boş. Önce CRM verisini aktarın.");
    return result.rows[0].document;
  }

  async function update(operation) {
    const client = await pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      const data = await read(client, true);
      return await operation(data, async (document) => {
        if (committed) throw new Error("İşlem zaten kaydedildi.");
        await client.query("UPDATE crm_state SET document = $1::jsonb WHERE id = 1", [JSON.stringify(document)]);
        await client.query("COMMIT");
        committed = true;
      });
    } finally {
      try {
        if (!committed) await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  }

  async function importSnapshot(data, beforeCommit = () => {}) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(1773156340)");
      await client.query(`
        CREATE TABLE IF NOT EXISTS crm_state (
          id smallint PRIMARY KEY CHECK (id = 1),
          document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object')
        )
      `);
      const result = await client.query(
        "INSERT INTO crm_state (id, document) VALUES (1, $1::jsonb) ON CONFLICT DO NOTHING RETURNING document",
        [JSON.stringify(data)],
      );
      if (!result.rowCount) throw new Error("Hedef veritabanında CRM kaydı var. Boş bir veritabanı kullanın.");
      if (!isDeepStrictEqual(result.rows[0].document, data)) {
        throw new Error("Aktarım sonrası veriler kaynakla uyuşmuyor.");
      }
      beforeCommit();
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return { read, update, importSnapshot, close: () => pool.end() };
}

module.exports = { openPostgres };
