import { DatabaseSync } from "node:sqlite";
import {
  applyTreeDiff,
  getNodeId,
  rowsToTrees,
  treeToRows,
  type HastNode,
  type Operation,
} from "./ast.ts";

export const NODE_TYPE = {
  DOMAIN: 0,
  ELEMENT: 1,
  ATTRIBUTE: 2,
  TEXT: 3,
  CDATA_SECTION: 4,
  ENTITY_REFERENCE: 5,
  ENTITY: 6,
  PROCESSING_INSTRUCTION: 7,
  COMMENT: 8,
  DOCUMENT: 9,
  DOCUMENT_TYPE: 10,
  DOCUMENT_FRAGMENT: 11,
  NOTATION: 12,
} as const;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS node_type (
  id INTEGER PRIMARY KEY,
  tag TEXT NOT NULL,
  description TEXT
);
CREATE TABLE IF NOT EXISTS node (
  id TEXT PRIMARY KEY,
  type_id INTEGER NOT NULL,
  name TEXT,
  value TEXT,
  FOREIGN KEY (type_id) REFERENCES node_type(id)
);
CREATE TABLE IF NOT EXISTS node_attachment (
  id TEXT PRIMARY KEY,
  parent_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE (parent_id, position),
  FOREIGN KEY (parent_id) REFERENCES node(id) ON DELETE CASCADE,
  FOREIGN KEY (child_id) REFERENCES node(id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO node_type (id, tag, description) VALUES
  (0,'DOMAIN','Domain Root'),
  (1,'ELEMENT','Element'),
  (2,'ATTRIBUTE','Attribute'),
  (3,'TEXT','Text'),
  (4,'CDATA_SECTION','Comment Data'),
  (5,'ENTITY_REFERENCE','Entity Reference'),
  (6,'ENTITY','Entity'),
  (7,'PROCESSING_INSTRUCTION','Processing Instruction'),
  (8,'COMMENT','Comment'),
  (9,'DOCUMENT','Document'),
  (10,'DOCUMENT_TYPE','Document Type'),
  (11,'DOCUMENT_FRAGMENT','Document Fragment'),
  (12,'NOTATION','Notation');
`;

export type TenantDb = {
  tenantId: string;
  sql: DatabaseSync;
};

const openDbs = new Map<string, TenantDb>();
const bus = new EventTarget();

export function dataDir(): string {
  return Deno.env.get("DOMOMO_DATA") ?? `${Deno.cwd()}/data`;
}

export function openTenantDb(tenantId: string, filePath?: string): TenantDb {
  const existing = openDbs.get(tenantId);
  if (existing) return existing;
  const path = filePath ?? `${dataDir()}/${tenantId}.sqlite`;
  if (path !== ":memory:") {
    Deno.mkdirSync(dataDir(), { recursive: true });
  }
  const sql = new DatabaseSync(path);
  sql.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  sql.exec(SCHEMA);
  const db = { tenantId, sql };
  openDbs.set(tenantId, db);
  return db;
}

export function closeTenantDb(tenantId: string) {
  const db = openDbs.get(tenantId);
  if (db) {
    db.sql.close();
    openDbs.delete(tenantId);
  }
}

type NodeRow = { id: string; type_id: number; name: string | null; value: string | null; tag: string };

function loadDocumentRows(sql: DatabaseSync, path: string) {
  const doc = sql.prepare(
    `SELECT n.id FROM node n WHERE n.type_id = ? AND n.name = ? LIMIT 1`,
  ).get(NODE_TYPE.DOCUMENT, path) as { id: string } | undefined;
  if (!doc) return null;

  const nodes = sql.prepare(`
    WITH RECURSIVE tree AS (
      SELECT n.id, n.type_id, n.name, n.value, nt.tag
      FROM node n JOIN node_type nt ON nt.id = n.type_id
      WHERE n.id = ?
      UNION ALL
      SELECT n.id, n.type_id, n.name, n.value, nt.tag
      FROM node_attachment a
      JOIN node n ON n.id = a.child_id
      JOIN node_type nt ON nt.id = n.type_id
      JOIN tree t ON t.id = a.parent_id
    )
    SELECT DISTINCT id, type_id, name, value, tag FROM tree
  `).all(doc.id) as NodeRow[];

  const ids = nodes.map((n) => n.id);
  if (ids.length === 0) return { rows: [], attachments: [] };

  const placeholders = ids.map(() => "?").join(",");
  const attachments = sql.prepare(
    `SELECT parent_id, child_id, position FROM node_attachment
     WHERE parent_id IN (${placeholders})`,
  ).all(...ids) as { parent_id: string; child_id: string; position: number }[];

  return {
    rows: nodes.map((n) => ({ id: n.id, type: n.tag, name: n.name, value: n.value })),
    attachments,
  };
}

export function fetchTree(db: TenantDb, path: string): HastNode | null {
  const packed = loadDocumentRows(db.sql, path);
  if (!packed || packed.rows.length === 0) return null;
  const trees = rowsToTrees(packed);
  return trees[0] ?? null;
}

export function putTree(db: TenantDb, path: string, tree: HastNode) {
  const existing = db.sql.prepare(
    `SELECT id FROM node WHERE type_id = ? AND name = ?`,
  ).get(NODE_TYPE.DOCUMENT, path) as { id: string } | undefined;

  db.sql.exec("BEGIN");
  try {
    if (existing) {
      const ids = db.sql.prepare(`
        WITH RECURSIVE tree AS (
          SELECT id FROM node WHERE id = ?
          UNION ALL
          SELECT a.child_id FROM node_attachment a JOIN tree t ON t.id = a.parent_id
        )
        SELECT id FROM tree
      `).all(existing.id) as { id: string }[];
      const delAtt = db.sql.prepare(
        `DELETE FROM node_attachment WHERE parent_id = ? OR child_id = ?`,
      );
      const delNode = db.sql.prepare(`DELETE FROM node WHERE id = ?`);
      for (const row of ids) delAtt.run(row.id, row.id);
      for (const row of ids) delNode.run(row.id);
    }
    const { rows, attachments } = treeToRows(tree, path);
    const insertNode = db.sql.prepare(
      `INSERT INTO node (id, type_id, name, value)
       VALUES (?, (SELECT id FROM node_type WHERE tag = ?), ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, type_id = excluded.type_id, value = excluded.value`,
    );
    for (const r of rows) {
      insertNode.run(r.id, r.type, r.name, r.value);
    }
    const insertAtt = db.sql.prepare(
      `INSERT INTO node_attachment (id, parent_id, child_id, position) VALUES (?, ?, ?, ?)`,
    );
    for (const a of attachments) {
      insertAtt.run(crypto.randomUUID(), a.parent_id, a.child_id, a.position);
    }
    db.sql.exec("COMMIT");
  } catch (e) {
    db.sql.exec("ROLLBACK");
    throw e;
  }
  notify(db.tenantId, path);
}

export function applyOps(db: TenantDb, path: string, ops: Operation[]) {
  const tree = fetchTree(db, path);
  if (!tree) throw new Error("NOT_FOUND");
  applyTreeDiff(tree, ops);
  putTree(db, path, tree);
}

export function notify(tenantId: string, path: string) {
  bus.dispatchEvent(new CustomEvent(`${tenantId}:${path}`));
}

export function subscribe(tenantId: string, path: string, fn: () => void): () => void {
  const key = `${tenantId}:${path}`;
  const handler = () => fn();
  bus.addEventListener(key, handler);
  return () => bus.removeEventListener(key, handler);
}

export { getNodeId };
