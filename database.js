import { bounds, compute, totals, integer, fail } from "./rules.js";
const MAX = 12 * 1024 * 1024;
const sides = ["entry", "exit", "legacy"];
const dbp = new Promise((resolve, reject) => {
  const req = indexedDB.open("MeuPonto-PWA-v2");
  req.onupgradeneeded = () => {
    const db = req.result;
    const records = db.createObjectStore("records", {
      keyPath: "id",
      autoIncrement: true,
    });
    records.createIndex("date", "date");
    db.createObjectStore("checks", { keyPath: "period" });
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
  req.onblocked = () =>
    reject(new Error("Feche outras abas do MeuPonto e recarregue."));
});
const request = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
async function tx(names, mode, fn) {
  const db = await dbp;
  const t = db.transaction(names, mode);
  const done = new Promise((resolve, reject) => {
    t.oncomplete = resolve;
    t.onabort = () => reject(t.error || new Error("Operação cancelada."));
    t.onerror = () => {};
  });
  done.catch(() => {});
  try {
    const value = await fn(t);
    await done;
    return value;
  } catch (e) {
    try {
      t.abort();
    } catch {}
    await done.catch(() => {});
    throw e;
  }
}
function keys(side) {
  return side === "legacy"
    ? ["photo", "photo_name", "photo_type"]
    : [`photo_${side}`, `photo_${side}_name`, `photo_${side}_type`];
}
async function imageType(blob) {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (
    b.length >= 8 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((x, i) => b[i] === x)
  )
    return "image/png";
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "image/jpeg";
  if (
    b.length >= 12 &&
    String.fromCharCode(...b.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...b.slice(8, 12)) === "WEBP"
  )
    return "image/webp";
  return null;
}
async function normalizePhoto(f) {
  if (!(f instanceof Blob) || !f.size) return null;
  if (f.size > MAX) fail("A foto deve ter até 12 MB.");
  let type = await imageType(f);
  if (!type) {
    try {
      const img = await createImageBitmap(f);
      const scale = Math.min(1, 2400 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      img.close();
      f = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92),
      );
      if (!f || f.size > MAX) throw Error();
      type = "image/jpeg";
    } catch {
      fail(
        "Foto não suportada. No iPhone, use Ajustes > Câmera > Formatos > Mais Compatível ou selecione JPG/PNG.",
      );
    }
  }
  return { blob: f.slice(0, f.size, type), type };
}
function checkValue(v) {
  bounds(v.period);
  if (!v.paid || typeof v.paid !== "object" || Array.isArray(v.paid))
    fail("Horas pagas inválidas.");
  const paid = {};
  for (const [k, n] of Object.entries(v.paid)) {
    if (!/^[1-9]\d{0,2}$/.test(k)) fail("Categoria inválida.");
    paid[k] = integer(n, 0, 60000, "Horas pagas");
  }
  const note = String(v.note || "").trim();
  if (note.length > 1000) fail("Observação muito longa.");
  return {
    period: v.period,
    paid,
    note,
    updated_at: String(v.updated_at || new Date().toISOString()),
  };
}
function overlap(rows, r) {
  return rows.some(
    (x) =>
      x.id !== r.id &&
      x.date === r.date &&
      x.entry < r.exit &&
      x.exit > r.entry,
  );
}
export async function api(path, opts = {}) {
  const url = new URL(path, "https://local.invalid"),
    p = url.pathname,
    m = opts.method || "GET";
  if (p === "/api/period" && m === "GET") {
    const period = url.searchParams.get("period"),
      range = bounds(period);
    return tx(["records", "checks"], "readonly", async (t) => {
      const rows = await request(
        t
          .objectStore("records")
          .index("date")
          .getAll(IDBKeyRange.bound(range.start, range.end)),
      );
      const check = await request(t.objectStore("checks").get(period));
      rows.sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          b.entry.localeCompare(a.entry) ||
          b.id - a.id,
      );
      return {
        period,
        ...range,
        rows,
        totals: totals(rows),
        check: check || null,
      };
    });
  }
  if (p === "/api/check") {
    if (m === "PUT") {
      const v = checkValue(JSON.parse(opts.body));
      await tx(["checks"], "readwrite", (t) =>
        request(t.objectStore("checks").put(v)),
      );
    } else if (m === "DELETE") {
      const period = url.searchParams.get("period");
      bounds(period);
      await tx(["checks"], "readwrite", (t) =>
        request(t.objectStore("checks").delete(period)),
      );
    } else fail("Operação inválida.");
    return { ok: true };
  }
  const match = p.match(/^\/api\/records\/(\d+)$/),
    id = match ? Number(match[1]) : null;
  if (m === "DELETE" && id) {
    await tx(["records"], "readwrite", (t) =>
      request(t.objectStore("records").delete(id)),
    );
    return { ok: true };
  }
  if ((m === "POST" && p === "/api/records") || (m === "PUT" && id)) {
    const f = opts.body,
      r = compute(Object.fromEntries(f)),
      pics = {};
    for (const side of ["entry", "exit"]) {
      const file = f.get("photo_" + side);
      const pic = await normalizePhoto(file);
      if (pic) {
        const [key, name, type] = keys(side);
        pics[key] = pic.blob;
        pics[name] = String(file.name || "comprovante").slice(0, 180);
        pics[type] = pic.type;
      }
    }
    return tx(["records"], "readwrite", async (t) => {
      const s = t.objectStore("records"),
        old = id ? await request(s.get(id)) : null;
      if (id && !old) fail("Registro não encontrado.");
      const row = {
        ...old,
        ...r,
        ...pics,
        created_at: old?.created_at || new Date().toISOString(),
      };
      for (const side of ["entry", "exit"])
        if (!row[keys(side)[0]]?.size)
          fail(
            `A foto do comprovante de ${side === "entry" ? "entrada" : "saída"} é obrigatória.`,
          );
      const same = await request(s.index("date").getAll(r.date));
      if (overlap(same, row))
        fail("Já existe um registro com horário sobreposto nesta data.");
      const newId = await request(s.put(row));
      return { ok: true, id: newId };
    });
  }
  fail("Operação desconhecida.");
}
export function photoUrl(row, side) {
  const b = row?.[keys(side)[0]];
  return b?.size ? URL.createObjectURL(b) : "";
}
const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
export async function exportBackup() {
  const data = await tx(["records", "checks"], "readonly", async (t) => ({
    records: await request(t.objectStore("records").getAll()),
    checks: await request(t.objectStore("checks").getAll()),
  }));
  for (const r of data.records)
    for (const side of sides) {
      const [key] = keys(side);
      if (r[key]?.size) r[key] = await toBase64(r[key]);
      else delete r[key];
    }
  return {
    format: "meuponto-backup",
    version: 2,
    exported_at: new Date().toISOString(),
    ...data,
  };
}
async function decodePhoto(b) {
  if (
    typeof b !== "string" ||
    b.length > Math.ceil(MAX / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(b)
  )
    fail("Foto inválida no backup.");
  const raw = atob(b),
    arr = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  const blob = new Blob([arr]);
  const type = await imageType(blob);
  if (!type || blob.size > MAX) fail("Foto inválida no backup.");
  return { blob: blob.slice(0, blob.size, type), type };
}
export async function importBackup(data) {
  if (
    data?.format !== "meuponto-backup" ||
    data.version !== 2 ||
    !Array.isArray(data.records) ||
    !Array.isArray(data.checks)
  )
    fail("Backup incompatível. Para SQLite, utilize o conversor incluído.");
  const records = [],
    ids = new Set(),
    checks = [],
    periods = new Set();
  for (const v of data.records) {
    const r = compute(v);
    r.id = integer(v.id, 1, Number.MAX_SAFE_INTEGER, "ID");
    if (ids.has(r.id) || overlap(records, r))
      fail("Registros duplicados ou sobrepostos no backup.");
    ids.add(r.id);
    r.created_at = String(v.created_at || "");
    for (const side of sides) {
      const [key, name, type] = keys(side);
      if (v[key]) {
        const pic = await decodePhoto(v[key]);
        r[key] = pic.blob;
        r[name] = String(v[name] || "comprovante").slice(0, 180);
        r[type] = pic.type;
      }
    }
    if (!r.photo?.size && (!r.photo_entry?.size || !r.photo_exit?.size))
      fail("Registro sem comprovantes válidos no backup.");
    records.push(r);
  }
  for (const v of data.checks) {
    const c = checkValue(v);
    if (periods.has(c.period)) fail("Competência duplicada no backup.");
    periods.add(c.period);
    checks.push(c);
  }
  await tx(["records", "checks"], "readwrite", async (t) => {
    const r = t.objectStore("records"),
      c = t.objectStore("checks");
    await request(r.clear());
    await request(c.clear());
    for (const v of records) await request(r.put(v));
    for (const v of checks) await request(c.put(v));
  });
  return { records: records.length, checks: checks.length };
}
