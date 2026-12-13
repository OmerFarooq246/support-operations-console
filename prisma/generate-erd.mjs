import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import prismaGenerator from "@prisma/generator-helper";

const quote = JSON.stringify;
const html = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tableName = (model) => model.dbName ?? model.name;
const columnName = (field) => field.dbName ?? field.name;

function foreignKeys(model) {
  return model.fields.filter((field) => field.relationFromFields?.length);
}

function isUnique(model, columns) {
  if (columns.length === 1 && model.fields.some(
    (field) => field.name === columns[0] && (field.isId || field.isUnique),
  )) return true;

  const keys = [model.primaryKey?.fields ?? [], ...model.uniqueFields];
  return keys.some((key) => key.length === columns.length && key.every((name) => columns.includes(name)));
}

function table(model) {
  const foreignColumns = new Set(foreignKeys(model).flatMap((field) => field.relationFromFields));
  const rows = model.fields.filter((field) => field.kind !== "object").map((field, index) => {
    const markers = [];
    if (field.isId || model.primaryKey?.fields.includes(field.name)) markers.push("PK");
    if (foreignColumns.has(field.name)) markers.push("FK");
    if (field.isUnique) markers.push("UQ");
    const color = index % 2 === 0 ? "#FFFFFF" : "#F1F5F9";
    const type = field.type + (field.isList ? "[]" : field.isRequired ? "" : "?");

    return `<TR><TD PORT="in_${field.name}" ALIGN="LEFT" BGCOLOR="${color}">${html(columnName(field))}</TD><TD ALIGN="LEFT" BGCOLOR="${color}"><FONT COLOR="#475569">${html(type)}</FONT></TD><TD PORT="out_${field.name}" ALIGN="LEFT" BGCOLOR="${color}"><FONT COLOR="#155E75">${markers.join(" ") || "&#160;"}</FONT></TD></TR>`;
  });

  const compositeUnique = model.uniqueFields.filter((columns) => columns.length > 1).map((columns) => {
    const names = columns.map((name) => columnName(model.fields.find((field) => field.name === name)));
    return `<TR><TD ALIGN="LEFT" COLSPAN="3"><FONT COLOR="#155E75">UQ (${html(names.join(", "))})</FONT></TD></TR>`;
  });

  return `  ${quote(model.name)} [label=<<TABLE BORDER="1" COLOR="#CBD5E1" CELLBORDER="0" CELLSPACING="0" CELLPADDING="5">
    <TR><TD COLSPAN="3" BGCOLOR="#164E63"><FONT COLOR="#FFFFFF"><B>${html(tableName(model))}</B></FONT></TD></TR>
    ${[...rows, ...compositeUnique].join("\n    ")}
  </TABLE>>];`;
}

function diagram(models) {
  const byName = new Map(models.map((model) => [model.name, model]));
  const edges = models.flatMap((model) => foreignKeys(model).map((field) => {
    const target = byName.get(field.type);
    const from = field.relationFromFields;
    const to = field.relationToFields;
    const optional = from.some((name) => !model.fields.find((column) => column.name === name).isRequired);
    const unique = isUnique(model, from);
    const arrowTail = optional ? "teeodot" : "teetee";
    const arrowHead = unique ? "teeodot" : "crowodot";
    return `  ${quote(target.name)}:${quote(`out_${to[0]}`)}:e -> ${quote(model.name)}:${quote(`in_${from[0]}`)}:w [arrowtail=${arrowTail}, arrowhead=${arrowHead}];`;
  }));

  return [
    "digraph schema {",
    '  graph [rankdir=LR, bgcolor="#FFFFFF", pad=0.28, nodesep=0.45, ranksep=0.8, dpi=144];',
    '  node [shape=plain, fontname="Helvetica", fontsize=10];',
    '  edge [dir=both, arrowsize=0.7, color="#64748B", penwidth=1.1];',
    ...models.map(table),
    ...edges,
    "}",
  ].join("\n");
}

function render(format, input) {
  const result = spawnSync("dot", [`-T${format}`], { input, maxBuffer: 16 * 1024 * 1024 });
  if (result.error?.code === "ENOENT") {
    throw new Error("Install Graphviz and ensure the dot command is on PATH.");
  }
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.toString().trim() || "Graphviz rendering failed.");
  return result.stdout;
}

prismaGenerator.generatorHandler({
  onManifest() {
    return { prettyName: "database ERD" };
  },
  async onGenerate({ dmmf, generator }) {
    const output = generator.output?.value;
    if (!output) throw new Error("Set an output directory for the Prisma ERD generator.");
    const source = diagram(dmmf.datamodel.models);
    const formats = ["svg", "png"];
    const images = formats.map((format) => render(format, source));
    await mkdir(output, { recursive: true });
    await Promise.all(formats.map((format, index) => writeFile(join(output, `schema.${format}`), images[index])));
  },
});
