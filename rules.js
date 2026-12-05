export const fail = (msg) => {
  throw Object.assign(new Error(msg), { status: 400 });
};
export function validDate(s) {
  if (
    typeof s !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    s < "1900-01-01" ||
    s > "9998-12-31"
  )
    return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
export function periodFor(date) {
  if (!validDate(date)) fail("Data inválida.");
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + (d >= 18 ? 1 : 0), 1));
  return t.toISOString().slice(0, 7);
}
export function bounds(period) {
  if (
    typeof period !== "string" ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(period) ||
    period < "1900-02" ||
    period > "9999-01"
  )
    fail("Competência inválida.");
  const [y, m] = period.split("-").map(Number);
  return {
    start: new Date(Date.UTC(y, m - 2, 18)).toISOString().slice(0, 10),
    end: period + "-17",
  };
}
export function clock(s) {
  if (typeof s !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s))
    fail("Informe horários válidos no formato HH:mm.");
  return Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
}
export function integer(v, min, max, label) {
  if (!/^\d+$/.test(String(v))) fail(label + " inválido.");
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    fail(label + " inválido.");
  return n;
}
export function compute(input) {
  const date = input.date;
  if (!validDate(date)) fail("Data inválida.");
  const start = clock(input.entry),
    end = clock(input.exit);
  if (end <= start) fail("A saída deve ser posterior à entrada no mesmo dia.");
  let pause = 0;
  const out = input.break_out || "",
    back = input.break_back || "";
  if (out || back) {
    const a = clock(out),
      b = clock(back);
    if (a < start || b > end || b <= a)
      fail("Intervalo inválido: deve estar dentro da jornada.");
    pause = b - a;
  }
  const worked = end - start - pause;
  if (worked <= 0) fail("A jornada deve ter minutos trabalhados.");
  const mode = input.mode;
  if (!["extra", "full"].includes(mode)) fail("Tipo de registro inválido.");
  const normal =
    mode === "extra" ? 0 : integer(input.normal, 0, worked, "Minutos normais");
  const extra = worked - normal;
  const rate = input.rate;
  if (!["50", "100", "other", "pending"].includes(rate))
    fail("Categoria inválida.");
  const other =
    rate === "other" ? integer(input.other_rate, 1, 999, "Percentual") : null;
  const kind = input.kind;
  if (!["weekday", "saturday", "sunday", "holiday", "other"].includes(kind))
    fail("Tipo de dia inválido.");
  const note = String(input.note || "").trim();
  if (note.length > 1000) fail("Observação muito longa.");
  return {
    date,
    entry: input.entry,
    exit: input.exit,
    break_out: out,
    break_back: back,
    mode,
    kind,
    normal,
    worked,
    extra,
    rate,
    other_rate: other,
    note,
  };
}
export function category(r) {
  return r.rate === "other" ? String(r.other_rate) : r.rate;
}
export function totals(rows) {
  const by_rate = {};
  let worked = 0,
    normal = 0,
    extra = 0;
  const days = new Set();
  for (const r of rows) {
    worked += r.worked;
    normal += r.normal;
    extra += r.extra;
    if (r.extra > 0) {
      days.add(r.date);
      const k = category(r);
      by_rate[k] = (by_rate[k] || 0) + r.extra;
    }
  }
  return {
    worked,
    normal,
    extra,
    days: days.size,
    count: rows.length,
    by_rate,
  };
}
