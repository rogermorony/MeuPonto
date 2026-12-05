import test from "node:test";
import assert from "node:assert/strict";
import { periodFor, bounds, compute, totals } from "../rules.js";
const base = {
  date: "2026-11-20",
  entry: "07:32",
  exit: "16:47",
  break_out: "12:03",
  break_back: "13:01",
  mode: "extra",
  kind: "holiday",
  rate: "100",
  note: "",
};
test("competências incluindo virada de ano", () => {
  assert.equal(periodFor("2026-11-17"), "2026-11");
  assert.equal(periodFor("2026-11-18"), "2026-12");
  assert.equal(periodFor("2026-12-18"), "2027-01");
  assert.deepEqual(bounds("2027-01"), {
    start: "2026-12-18",
    end: "2027-01-17",
  });
});
test("minutos exatos e intervalo", () => {
  const r = compute(base);
  assert.equal(r.worked, 497);
  assert.equal(r.extra, 497);
});
test("jornada completa separa minutos normais", () => {
  const r = compute({ ...base, mode: "full", normal: 480 });
  assert.equal(r.extra, 17);
});
test("horários e datas inválidos", () => {
  for (const v of [
    { exit: "06:00" },
    { entry: "24:00" },
    { break_back: "" },
    { break_out: "06:00" },
    { date: "2026-02-30" },
    { mode: "full", normal: 600 },
  ])
    assert.throws(() => compute({ ...base, ...v }));
});
test("somatório e dias únicos", () => {
  const a = compute(base),
    b = compute({
      ...base,
      entry: "18:00",
      exit: "18:32",
      break_out: "",
      break_back: "",
      rate: "50",
    });
  assert.deepEqual(totals([a, b]), {
    worked: 529,
    normal: 0,
    extra: 529,
    days: 1,
    count: 2,
    by_rate: { 50: 32, 100: 497 },
  });
});
