import { api, photoUrl, exportBackup, importBackup } from "./database.js";
("use strict");
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, "0");
const fmt = (n) =>
  `${n < 0 ? "−" : ""}${pad(Math.floor(Math.abs(n) / 60))}h${pad(Math.abs(n) % 60)}`;
const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const shift = (p, n) => {
  const [y, m] = p.split("-").map(Number),
    d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const periodFor = (d) =>
  Number(d.slice(8)) >= 18 ? shift(d.slice(0, 7), 1) : d.slice(0, 7);
const dateFmt = (d) => d.split("-").reverse().join("/");
const kindNames = {
  weekday: "Dia útil",
  saturday: "Sábado",
  sunday: "Domingo",
  holiday: "Feriado",
  other: "Outro",
};
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const rateName = (r) =>
  r.rate === "pending"
    ? "A classificar"
    : `${r.rate === "other" ? r.other_rate : r.rate}%`;
const pauseOf = (r) =>
  r.break_out ? `${r.break_out}–${r.break_back}` : "Sem intervalo";
let period = periodFor(localDate()),
  data = null,
  editing = null,
  previewUrls = { entry: null, exit: null },
  seq = 0;
let rowUrls = [];
function linkPhoto(r, side) {
  const url = photoUrl(r, side);
  if (url) rowUrls.push(url);
  return url;
}
function showExisting(side, r) {
  clearPreview(side);
  const url = photoUrl(r, side);
  if (url) {
    previewUrls[side] = url;
    showPreview(side, url);
  }
}
function message(s, ok = false) {
  $("message").innerHTML =
    `<div class="alert ${ok ? "alert-success" : "alert-danger"} py-2">${esc(s)}</div>`;
  $("message").scrollIntoView({ block: "nearest" });
}
function clearMessage() {
  $("message").textContent = "";
}
function badge(el, text, cls = "") {
  el.textContent = text;
  el.className = "status " + cls;
}
async function load(p = period) {
  const token = ++seq;
  try {
    const d = await api("/api/period?period=" + encodeURIComponent(p));
    if (token !== seq) return;
    period = p;
    data = d;
    render();
  } catch (e) {
    if (token === seq) message(e.message);
  }
}
function render() {
  const { start, end, rows, totals: t } = data;
  $("periodInput").value = period;
  $("periodTitle").textContent = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(period + "-01T00:00:00Z"));
  $("periodRange").textContent =
    `${dateFmt(start)} a ${dateFmt(end)} · fechamento dia 17`;
  const today = localDate(),
    day = (s) => Date.parse(s + "T00:00:00Z") / 86400000,
    all = day(end) - day(start) + 1,
    elapsed = Math.max(0, Math.min(all, day(today) - day(start) + 1));
  $("progress").style.width = (100 * elapsed) / all + "%";
  if (today < start) {
    badge($("periodState"), "Período futuro", "neutral");
    $("remaining").textContent = "Ainda não iniciado";
  } else if (today > end) {
    badge($("periodState"), "Período fechado", "neutral");
    $("remaining").textContent = "Fechamento em " + dateFmt(end);
  } else {
    badge($("periodState"), "Período aberto");
    $("remaining").textContent =
      today === end
        ? "Fecha hoje"
        : `${day(end) - day(today)} dias para fechar`;
  }
  $("extraTotal").textContent = fmt(t.extra);
  $("daysTotal").textContent = String(t.days).padStart(2, "0");
  $("recordsCount").textContent = `${t.count} registro(s)`;
  $("rate50").textContent = fmt(t.by_rate["50"] || 0);
  $("rate100").textContent = fmt(t.by_rate["100"] || 0);
  $("detailTotals").textContent =
    `${fmt(t.worked)} trabalhadas · ${fmt(t.normal)} normais · ${fmt(t.extra)} extras`;
  if (t.by_rate.pending)
    $("detailTotals").textContent +=
      ` · ${fmt(t.by_rate.pending)} a classificar`;
  closeViewer();
  rowUrls.forEach(URL.revokeObjectURL);
  rowUrls = [];
  $("rows").innerHTML = rows
    .map(
      (r) =>
        `<tr><td><strong>${dateFmt(r.date)}</strong><small>${kindNames[r.kind]}</small></td><td>${r.entry} – ${r.exit}<small>${r.mode === "full" ? "Jornada completa" : "Período extra"}</small></td><td>${pauseOf(r)}</td><td>${fmt(r.worked)}<small>Normais: ${fmt(r.normal)}</small></td><td><strong>${fmt(r.extra)}</strong></td><td>${r.extra ? rateName(r) : "—"}${r.note ? `<small>${esc(r.note)}</small>` : ""}</td><td class="no-print"><div class="d-flex flex-wrap gap-1">${r.photo_entry_name ? `<a class="btn btn-outline-secondary" href="${linkPhoto(r, "entry")}" target="_blank" rel="noopener" title="${esc(r.photo_entry_name)}">Entrada</a>` : ""}${r.photo_exit_name ? `<a class="btn btn-outline-secondary" href="${linkPhoto(r, "exit")}" target="_blank" rel="noopener" title="${esc(r.photo_exit_name)}">Saída</a>` : ""}${r.photo_name ? `<a class="btn btn-outline-secondary" href="${linkPhoto(r, "legacy")}" target="_blank" rel="noopener">Foto antiga</a>` : ""}${!r.photo_entry_name || !r.photo_exit_name ? '<small class="text-danger">Fotos pendentes</small>' : ""}<button class="btn btn-outline-secondary" data-edit="${r.id}">Editar</button><button class="btn btn-outline-danger" data-delete="${r.id}">Excluir</button></div></td></tr>`,
    )
    .join("");
  $("empty").hidden = rows.length !== 0;
  renderCheck();
}
function closeViewer() {
  $("viewerImg").removeAttribute("src");
  $("viewer").hidden = true;
}
function openViewer(url, label) {
  closeViewer();
  $("viewerTitle").textContent = label;
  $("viewerImg").src = url;
  $("viewer").hidden = false;
  $("viewerClose").focus();
}
$("viewerClose").onclick = closeViewer;
$("viewer").addEventListener("click", (e) => {
  if (e.target === $("viewer")) closeViewer();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("viewer").hidden) closeViewer();
});
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="blob:"]');
  if (a) {
    e.preventDefault();
    openViewer(a.href, a.textContent.trim());
  }
});
function clearPreview(side) {
  if (previewUrls[side]) URL.revokeObjectURL(previewUrls[side]);
  previewUrls[side] = null;
  $("preview_" + side).hidden = true;
  $("preview_" + side).removeAttribute("src");
}
function showPreview(side, url) {
  $("preview_" + side).src = url;
  $("preview_" + side).hidden = false;
}
function clearPreviews() {
  for (const side of ["entry", "exit"]) clearPreview(side);
}
function setNormal(n) {
  $("normalHours").value = Math.floor(n / 60);
  $("normalMins").value = n % 60;
}
function suggestNormal() {
  const kind = $("kind").value,
    d = new Date($("date").value + "T00:00:00Z").getUTCDay();
  const n = kind === "weekday" ? (d === 5 ? 480 : 540) : 0;
  setNormal(n);
  $("normalHint").textContent =
    `Sugestão: ${fmt(n)} de jornada normal. Ajuste se necessário.`;
}
function dateKind() {
  const d = new Date($("date").value + "T00:00:00Z").getUTCDay();
  $("kind").value = d === 6 ? "saturday" : d === 0 ? "sunday" : "weekday";
  suggestNormal();
}
function openEditor(r = null) {
  editing = r?.id || null;
  clearMessage();
  clearPreviews();
  $("recordForm").reset();
  $("editorTitle").textContent = r ? "Editar registro" : "Novo registro";
  for (const side of ["entry", "exit"]) {
    const has = !!r?.["photo_" + side + "_name"];
    $("photo_" + side).required = !has;
    $("photoHint_" + side).textContent = has
      ? "Deixe vazio para manter a foto atual."
      : "Foto de até 12 MB · JPG, PNG ou WebP";
    if (has) showExisting(side, r);
  }
  $("legacyPhoto").hidden = !r?.photo_name;
  $("legacyPhoto").innerHTML = r?.photo_name
    ? `<div class="alert alert-warning">Comprovante anterior preservado: <a href="${linkPhoto(r, "legacy")}" target="_blank" rel="noopener">ver foto antiga</a>. Se ainda não houver as duas fotos identificadas, anexe-as para salvar.</div>`
    : "";
  if (r) {
    for (const k of [
      "date",
      "kind",
      "mode",
      "entry",
      "exit",
      "break_out",
      "break_back",
      "rate",
      "other_rate",
      "note",
    ])
      $(k).value = r[k] ?? "";
    setNormal(r.normal);
    $("normalHint").textContent = "Confira a quantidade de horas normais.";
  } else {
    $("date").value =
      period === periodFor(localDate())
        ? localDate()
        : data?.end || localDate();
    dateKind();
  }
  $("editor").hidden = false;
  calc();
  $("editor").scrollIntoView({ behavior: "smooth", block: "start" });
}
function closeEditor() {
  editing = null;
  clearPreviews();
  $("editor").hidden = true;
}
const clock = (s) =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
    ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
    : NaN;
function calc() {
  const full = $("mode").value === "full";
  $("normalGroup").hidden = !full;
  $("otherGroup").hidden = $("rate").value !== "other";
  $("other_rate").required = $("rate").value === "other";
  const a = clock($("entry").value),
    b = clock($("exit").value),
    x = $("break_out").value,
    y = $("break_back").value;
  let error = "",
    pause = 0,
    worked = b - a,
    normal = 0;
  if (!Number.isFinite(worked)) error = "";
  else if (worked <= 0)
    error = "A saída deve ser posterior à entrada no mesmo dia.";
  if (x || y) {
    const c = clock(x),
      d = clock(y);
    if (!Number.isFinite(c) || !Number.isFinite(d) || c < a || d > b || d <= c)
      error = "Informe a saída e retorno do intervalo dentro da jornada.";
    else pause = d - c;
  }
  worked -= pause;
  if (full) {
    const h = $("normalHours").value,
      m = $("normalMins").value;
    normal = Number(h) * 60 + Number(m);
    if (
      h === "" ||
      m === "" ||
      !Number.isInteger(Number(h)) ||
      !Number.isInteger(Number(m)) ||
      Number(h) < 0 ||
      Number(m) < 0 ||
      Number(m) > 59 ||
      normal > worked
    )
      error =
        "A jornada normal não pode superar o tempo trabalhado. Ajuste as horas normais.";
  }
  if (Number.isFinite(worked) && worked <= 0 && !error)
    error = "A jornada precisa ter minutos trabalhados.";
  const valid = Number.isFinite(worked) && worked > 0 && !error;
  $("calcWorked").textContent = valid ? fmt(worked) : "—";
  $("calcPause").textContent = valid ? fmt(pause) : "—";
  $("calcExtra").textContent = valid ? fmt(worked - normal) : "—";
  $("calcError").textContent = error;
  return { valid, normal };
}
$("recordForm").addEventListener("input", calc);
$("date").addEventListener("change", () => {
  dateKind();
  calc();
});
$("kind").addEventListener("change", () => {
  suggestNormal();
  calc();
});
$("mode").addEventListener("change", () => {
  if ($("mode").value === "full" && !editing) suggestNormal();
  calc();
});
for (const side of ["entry", "exit"])
  $("photo_" + side).addEventListener("change", () => {
    clearPreview(side);
    const f = $("photo_" + side).files[0];
    if (f) {
      previewUrls[side] = URL.createObjectURL(f);
      showPreview(side, previewUrls[side]);
    } else if (
      editing &&
      data?.rows.find((r) => r.id === editing)?.["photo_" + side + "_name"]
    )
      showExisting(
        side,
        data.rows.find((r) => r.id === editing),
      );
  });
$("recordForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const c = calc();
  if (!c.valid) {
    message("Confira os horários antes de salvar.");
    return;
  }
  const form = new FormData(e.target);
  form.set("normal", String(c.normal));
  const id = editing,
    target = periodFor($("date").value);
  $("save").disabled = true;
  try {
    await api(id ? `/api/records/${id}` : "/api/records", {
      method: id ? "PUT" : "POST",
      body: form,
    });
    closeEditor();
    await load(target);
    message(
      id ? "Registro atualizado." : "Registro salvo com os comprovantes.",
      true,
    );
  } catch (e) {
    message(e.message);
  } finally {
    $("save").disabled = false;
  }
});
$("rows").addEventListener("click", async (e) => {
  const edit = e.target.closest("[data-edit]"),
    del = e.target.closest("[data-delete]");
  if (edit)
    openEditor(data.rows.find((r) => r.id === Number(edit.dataset.edit)));
  if (
    del &&
    confirm(
      "Excluir este registro e seus comprovantes? Esta ação não pode ser desfeita.",
    )
  ) {
    try {
      await api("/api/records/" + del.dataset.delete, { method: "DELETE" });
      if (editing === Number(del.dataset.delete)) closeEditor();
      await load();
      message("Registro excluído.", true);
    } catch (e) {
      message(e.message);
    }
  }
});
function renderCheck() {
  const by = data.totals.by_rate,
    paid = data.check?.paid || {},
    keys = [...new Set(["50", "100", ...Object.keys(by), ...Object.keys(paid)])]
      .filter((k) => k !== "pending")
      .sort((a, b) => Number(a) - Number(b));
  $("checkRows").innerHTML = keys
    .map((k) => {
      const v = paid[k];
      return `<tr data-rate="${k}"><td><strong>${k}%</strong></td><td>${fmt(by[k] || 0)}</td><td><div class="d-flex align-items-center gap-1"><input class="form-control form-control-sm paid-input" type="number" min="0" max="1000" placeholder="h" aria-label="Horas pagas ${k}%" data-hours value="${v === undefined ? "" : Math.floor(v / 60)}"><span>:</span><input class="form-control form-control-sm paid-input" type="number" min="0" max="59" placeholder="min" aria-label="Minutos pagos ${k}%" data-mins value="${v === undefined ? "" : pad(v % 60)}"></div></td><td data-diff>—</td></tr>`;
    })
    .join("");
  $("checkNote").value = data.check?.note || "";
  $("pendingNotice").hidden = !by.pending;
  $("pendingNotice").textContent = by.pending
    ? `${fmt(by.pending)} ainda sem classificação de adicional. Classifique antes de concluir a conferência.`
    : "";
  checkCalc();
}
function checkCalc() {
  if (!data) return;
  let complete = true,
    divergent = false,
    any = false;
  const paid = {};
  for (const row of $("checkRows").querySelectorAll("tr")) {
    const k = row.dataset.rate,
      h = row.querySelector("[data-hours]").value,
      m = row.querySelector("[data-mins]").value,
      cell = row.querySelector("[data-diff]"),
      expected = data.totals.by_rate[k] || 0;
    cell.className = "";
    if (h === "" && m === "") {
      cell.textContent = "—";
      if (expected) complete = false;
      continue;
    }
    const hv = Number(h || 0),
      mv = Number(m || 0);
    if (
      !Number.isInteger(hv) ||
      !Number.isInteger(mv) ||
      hv < 0 ||
      hv > 1000 ||
      mv < 0 ||
      mv > 59 ||
      hv * 60 + mv > 60000
    ) {
      cell.textContent = "Inválido";
      complete = false;
      continue;
    }
    const n = hv * 60 + mv;
    paid[k] = n;
    any = true;
    const diff = expected - n;
    cell.textContent = fmt(diff);
    if (diff) {
      cell.className = "text-danger fw-bold";
      divergent = true;
    } else cell.className = "text-success";
  }
  if (data.totals.by_rate.pending) complete = false;
  const saved =
    !!data.check &&
    JSON.stringify(paid) === JSON.stringify(data.check.paid) &&
    $("checkNote").value === data.check.note;
  if (!saved)
    badge(
      $("checkState"),
      any ? "Não salvo" : "Aguardando conferência",
      "neutral",
    );
  else if (divergent) badge($("checkState"), "Divergente", "bad");
  else if (!complete || !any)
    badge($("checkState"), "Conferência parcial", "warn");
  else badge($("checkState"), "Conferido");
  return paid;
}
$("checkForm").addEventListener("input", checkCalc);
$("checkForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!data) return;
  try {
    await api("/api/check", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        period,
        paid: checkCalc(),
        note: $("checkNote").value,
      }),
    });
    await load();
    message("Conferência salva.", true);
  } catch (e) {
    message(e.message);
  }
});
$("clearCheck").addEventListener("click", async () => {
  if (!data || !confirm("Limpar a conferência desta competência?")) return;
  try {
    await api("/api/check?period=" + period, { method: "DELETE" });
    await load();
    message("Conferência removida.", true);
  } catch (e) {
    message(e.message);
  }
});
function navigate(p) {
  if (!p) return;
  if (editing || !$("editor").hidden) {
    if (!confirm("Fechar o formulário sem salvar?")) {
      $("periodInput").value = period;
      return;
    }
    closeEditor();
  }
  clearMessage();
  load(p);
}
$("prev").onclick = () => navigate(shift(period, -1));
$("next").onclick = () => navigate(shift(period, 1));
$("today").onclick = () => navigate(periodFor(localDate()));
$("periodInput").onchange = (e) => navigate(e.target.value);
$("new").onclick = $("emptyNew").onclick = () => openEditor();
$("cancel").onclick = $("cancelTop").onclick = closeEditor;
$("theme").onclick = () => {
  const dark = document.body.classList.toggle("dark");
  localStorage.setItem("meuponto-theme", dark ? "dark" : "light");
};
if (localStorage.getItem("meuponto-theme") === "dark")
  document.body.classList.add("dark");
$("print").onclick = () => window.print();
$("csv").onclick = () => {
  if (!data) return;
  const quote = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const rows = [
    [
      "Data",
      "Entrada",
      "Saída",
      "Saída intervalo",
      "Retorno intervalo",
      "Tipo",
      "Registro",
      "Minutos trabalhados",
      "Minutos normais",
      "Minutos extras",
      "Adicional",
      "Observação",
      "Comprovante entrada",
      "Comprovante saída",
      "Comprovante antigo",
    ],
    ...data.rows.map((r) => [
      dateFmt(r.date),
      r.entry,
      r.exit,
      r.break_out,
      r.break_back,
      kindNames[r.kind],
      r.mode === "full" ? "Jornada completa" : "Somente extras",
      r.worked,
      r.normal,
      r.extra,
      rateName(r),
      r.note,
      r.photo_entry_name,
      r.photo_exit_name,
      r.photo_name,
    ]),
    [],
    ["Total trabalhado", fmt(data.totals.worked)],
    ["Total normal", fmt(data.totals.normal)],
    ["Total extra", fmt(data.totals.extra)],
    ...Object.entries(data.totals.by_rate).map(([k, v]) => [
      k === "pending" ? "A classificar" : k + "%",
      fmt(v),
    ]),
  ];
  const url = URL.createObjectURL(
    new Blob(
      ["\ufeff" + rows.map((r) => r.map(quote).join(";")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `MeuPonto-${period}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
function download(blob, name) {
  const u = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = u;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}
$("backup").onclick = async () => {
  const btn = $("backup");
  btn.disabled = true;
  try {
    const data = await exportBackup();
    download(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
      `MeuPonto-backup-${localDate()}.json`,
    );
    message("Backup gerado. Guarde o arquivo em um local seguro.", true);
  } catch (e) {
    message(e.message);
  } finally {
    btn.disabled = false;
  }
};
$("restore").onchange = async () => {
  const f = $("restore").files[0];
  if (!f) return;
  try {
    if (
      !confirm(
        "Importar substitui TODOS os registros e conferências deste dispositivo. Faça um backup antes. Continuar?",
      )
    )
      return;
    const result = await importBackup(JSON.parse(await f.text()));
    closeEditor();
    await load();
    message(
      `${result.records} registro(s) e ${result.checks} conferência(s) restaurados.`,
      true,
    );
  } catch (e) {
    message(e.message);
  } finally {
    $("restore").value = "";
  }
};
function net() {
  $("network").textContent = navigator.onLine
    ? "● Neste dispositivo"
    : "● Sem internet";
}
window.addEventListener("online", net);
window.addEventListener("offline", net);
net();
if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("./sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      $("offlineStatus").textContent =
        "Pronto para uso offline neste dispositivo.";
    })
    .catch(() => {
      $("offlineStatus").textContent =
        "Offline indisponível: abra por HTTPS ou localhost.";
    });
} else $("offlineStatus").textContent = "Offline indisponível neste navegador.";
$("persist").onclick = async () => {
  try {
    const granted = await navigator.storage?.persist?.();
    message(
      granted
        ? "Armazenamento persistente concedido. Continue fazendo backups."
        : "O navegador não concedeu armazenamento persistente. Faça backups regularmente.",
      !!granted,
    );
  } catch (e) {
    message(e.message);
  }
};
load();