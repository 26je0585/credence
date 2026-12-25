import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { PDFDocument } from "happypdf";

test("embedded Telugu and Devanagari fonts can render names in a PDF", async () => {
  const fontDirectory = path.join(process.cwd(), "public", "fonts");

  const [teluguBytes, devanagariBytes] = await Promise.all([
    readFile(path.join(fontDirectory, "NotoSansTelugu-Regular.ttf")),
    readFile(path.join(fontDirectory, "NotoSansDevanagari-Regular.ttf")),
  ]);

  const pdf = await PDFDocument.create();
  const [teluguFont, devanagariFont] = await Promise.all([
    pdf.embedFont(teluguBytes, { subset: true }),
    pdf.embedFont(devanagariBytes, { subset: true }),
  ]);

  const page = pdf.addPage([595, 842]);

  page.drawText("తెలుగు పేరు", {
    x: 40,
    y: 700,
    size: 24,
    font: teluguFont,
  });

  page.drawText("हिन्दी नाम", {
    x: 40,
    y: 640,
    size: 24,
    font: devanagariFont,
  });

  const output = await pdf.save();
  const header = Buffer.from(output).subarray(0, 5).toString("ascii");

  assert.equal(header, "%PDF-");
  assert.ok(output.byteLength > 1000);
});
