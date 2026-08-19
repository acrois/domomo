export type HastNode = {
  type: string;
  tagName?: string;
  name?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  data?: { id?: string };
};

export type Operation = {
  type: "insert" | "delete" | "update";
  id: string;
  parentId?: string;
  node?: HastNode;
  position?: number;
};

export const getNodeId = (node: HastNode): string | undefined => {
  return typeof (node as { id?: unknown }).id === "string"
    ? (node as { id?: string }).id
    : node.data?.id;
};

export const findNodeById = (children: HastNode[], id: string) =>
  children.find((child) => getNodeId(child) === id);

export const flattenTree = (node: HastNode): HastNode[] => [
  node,
  ...(node.children ?? []).flatMap(flattenTree),
];

export const findNodeByIdRecursive = (children: HastNode[], id: string) =>
  findNodeById(children.flatMap(flattenTree), id);

const hasUpdate = (name: keyof HastNode, a: HastNode, b: HastNode, stringify = false) => {
  if (!(name in a) || !(name in b)) return false;
  return stringify
    ? JSON.stringify(a[name]) !== JSON.stringify(b[name])
    : a[name] !== b[name];
};

export const diffTrees = (oldNode: HastNode, newNode: HastNode): Operation[] => {
  let operations: Operation[] = [];
  if (!oldNode.children || !newNode.children) return operations;

  for (const child of oldNode.children) {
    const cId = getNodeId(child);
    if (!cId) continue;
    const corresponding = findNodeById(newNode.children, cId);
    if (corresponding) {
      const hasValueUpdate = hasUpdate("value", child, corresponding);
      const hasPropertyUpdate = hasUpdate("properties", child, corresponding, true);
      const hasNameUpdate = hasUpdate("name", child, corresponding) ||
        child.tagName !== corresponding.tagName;
      const hasTypeUpdate = hasUpdate("type", child, corresponding);
      if (hasValueUpdate || hasPropertyUpdate || hasNameUpdate || hasTypeUpdate) {
        const update: Operation = { type: "update", id: cId, node: { type: corresponding.type } };
        if (hasValueUpdate) update.node!.value = corresponding.value;
        if (hasPropertyUpdate) update.node!.properties = corresponding.properties;
        if (hasNameUpdate) update.node!.name = corresponding.name ?? corresponding.tagName;
        operations.push(update);
      }
      operations = operations.concat(diffTrees(child, corresponding));
    } else {
      operations.push({ type: "delete", id: cId, parentId: getNodeId(newNode) });
    }
  }

  newNode.children.forEach((child, index) => {
    const cId = getNodeId(child);
    if (!cId) return;
    if (!findNodeById(oldNode.children!, cId)) {
      operations.push({
        type: "insert",
        id: cId,
        parentId: getNodeId(newNode),
        position: index,
        node: child,
      });
    }
  });

  return operations;
};

export const applyTreeDiff = (tree: HastNode, operations: Operation[]) => {
  for (const op of operations) {
    switch (op.type) {
      case "insert": {
        let parent = op.parentId
          ? findNodeByIdRecursive(tree.children ?? [], op.parentId)
          : tree;
        if (!parent) parent = tree;
        if (!op.node) throw new Error("Invalid node");
        parent.children ??= [];
        parent.children.splice(op.position ?? parent.children.length, 0, op.node);
        break;
      }
      case "update": {
        const existing = findNodeByIdRecursive(tree.children ?? [], op.id);
        if (!op.node || !existing) throw new Error("Invalid empty content.");
        if (op.node.type) existing.type = op.node.type;
        if (op.node.properties) existing.properties = op.node.properties;
        if (op.node.name) {
          existing.name = op.node.name;
          existing.tagName = op.node.name;
        }
        if (op.node.value !== undefined) existing.value = op.node.value;
        break;
      }
      case "delete": {
        let parent = op.parentId
          ? findNodeByIdRecursive(tree.children ?? [], op.parentId)
          : tree;
        if (!parent) parent = tree;
        if (parent.children) {
          const index = parent.children.findIndex((c) => getNodeId(c) === op.id);
          if (index !== -1) parent.children.splice(index, 1);
        }
        break;
      }
    }
  }
};

export type DbRow = { id: string; type: string; name: string | null; value: string | null };
export type DbAttachment = { parent_id: string; child_id: string; position: number };

export const rowsToTrees = (
  { rows, attachments }: { rows: DbRow[]; attachments: DbAttachment[] },
): HastNode[] => {
  const nodes: HastNode[] = rows.map((r) => {
    let type = r.type;
    if (type === "DOCUMENT") type = "root";
    else if (type === "DOCUMENT_TYPE") type = "doctype";
    else type = type.toLowerCase();

    const rowNode: HastNode = { type, data: { id: r.id } };
    switch (type) {
      case "root":
        rowNode.children = [];
        break;
      case "element":
        rowNode.tagName = r.name ?? undefined;
        rowNode.children = [];
        rowNode.properties = {};
        break;
      case "attribute":
        rowNode.tagName = r.name ?? undefined;
        rowNode.value = r.value ?? undefined;
        break;
      case "comment":
      case "text":
        rowNode.value = r.value ?? undefined;
        break;
    }
    return rowNode;
  });

  for (const a of attachments ?? []) {
    const parent = nodes.find((n) => getNodeId(n) === a.parent_id);
    const child = nodes.find((n) => getNodeId(n) === a.child_id);
    if (!parent || !child) continue;
    if (parent.type === "element" && child.type === "attribute") {
      let k = child.tagName ?? "attr";
      let v: unknown = child.value;
      try {
        v = JSON.parse(child.value ?? "null");
      } catch {
        v = child.value;
      }
      if (k === "className") k = "class";
      parent.properties ??= {};
      parent.properties[k] = v;
    } else {
      parent.children ??= [];
      parent.children.splice(a.position || 0, 0, child);
    }
  }

  return nodes;
};

export const treeToRows = (
  node: HastNode,
  documentPath?: string,
  idGenerator?: () => string,
): { rows: DbRow[]; attachments: DbAttachment[] } => {
  const idg = idGenerator ?? (() => crypto.randomUUID());
  const id = getNodeId(node) || idg();
  let type: string | undefined;
  let name: string | null = null;
  let value: string | null = null;

  switch (node.type) {
    case "root":
      type = "DOCUMENT";
      name = documentPath ?? null;
      break;
    case "doctype":
      type = "DOCUMENT_TYPE";
      name = "!doctype";
      value = "!DOCTYPE html";
      break;
    case "element":
      type = "ELEMENT";
      name = node.tagName ?? null;
      break;
    case "comment":
    case "text":
      type = node.type.toUpperCase();
      value = node.value ?? null;
      break;
    default:
      type = node.type.toUpperCase();
      break;
  }

  const rows: DbRow[] = [{ id, type: type!, name, value }];
  const attachments: DbAttachment[] = [];

  if (node.children) {
    for (const child of node.children) {
      const ttr = treeToRows(child, documentPath, idg);
      rows.push(...ttr.rows);
      attachments.push(...ttr.attachments);
      attachments.push({
        parent_id: id,
        child_id: ttr.rows[0]!.id,
        position: attachments.filter((pv) => pv.parent_id === id).length,
      });
    }
  }

  if (node.type === "element" && node.properties) {
    for (const k of Object.keys(node.properties)) {
      const attrId = idg();
      rows.push({
        id: attrId,
        type: "ATTRIBUTE",
        name: k,
        value: JSON.stringify(node.properties[k]),
      });
      attachments.push({
        parent_id: id,
        child_id: attrId,
        position: attachments.filter((pv) => pv.parent_id === id).length,
      });
    }
  }

  return { rows, attachments };
};

/** Semantic text extracted from a tree — for functional tests, not minify snapshots. */
export const treeText = (node: HastNode): string => {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(treeText).join("");
};
