// Execute com Node.js 22.13+ no computador, nunca publique o backup.
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";
const [source, target = "MeuPonto-backup-convertido.json"] =
  process.argv.slice(2);
if (!source) {
  console.error(
    "Uso: node tools/converter-sqlite.js arquivo.sqlite [saida.json]",
  );
  process.exit(1);
}
const db = new DatabaseSync(source, { readOnly: true });
try {
  const records = db
    .prepare("SELECT * FROM records ORDER BY id")
    .all()
    .map((r) => {
      const out = { ...r };
      for (const k of ["photo", "photo_entry", "photo_exit"]) {
        if (r[k]?.length) out[k] = Buffer.from(r[k]).toString("base64");
        else delete out[k];
      }
      return out;
    });
  const checks = db
    .prepare("SELECT * FROM checks")
    .all()
    .map((c) => ({ ...c, paid: JSON.parse(c.paid) }));
  writeFileSync(
    target,
    JSON.stringify({
      format: "meuponto-backup",
      version: 2,
      exported_at: new Date().toISOString(),
      records,
      checks,
    }),
    { flag: "wx" },
  );
  console.log(
    `${records.length} registros e ${checks.length} conferências convertidos para ${target}. Não publique esse arquivo no GitHub.`,
  );
} finally {
  db.close();
}
