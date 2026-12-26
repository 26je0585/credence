export type Script = "latin" | "telugu" | "devanagari";

export type TextRun = {
  text: string;
  script: Script;
};

export class UnsupportedCertificateScriptError extends Error {
  constructor() {
    super(
      "Certificate text currently supports English, Telugu and Hindi. Please check the name, event title and venue.",
    );
    this.name = "UnsupportedCertificateScriptError";
  }
}

// Punctuation outside Latin-1 that the built-in Helvetica font can draw.
const EXTRA_LATIN = new Set("\u2018\u2019\u201A\u201C\u201D\u201E\u2013\u2014\u2026\u2022\u20AC\u2122");

// Zero-width joiners are part of normal Indic typing.
const JOINERS = new Set("\u200C\u200D");

function scriptOf(character: string): Script {
  const codePoint = character.codePointAt(0)!;

  if (codePoint >= 0x0c00 && codePoint <= 0x0c7f) return "telugu";

  if (
    (codePoint >= 0x0900 && codePoint <= 0x097f) ||
    (codePoint >= 0xa8e0 && codePoint <= 0xa8ff)
  ) {
    return "devanagari";
  }

  if (codePoint <= 0x00ff || EXTRA_LATIN.has(character)) return "latin";

  throw new UnsupportedCertificateScriptError();
}

export function splitTextIntoScriptRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];

  for (const character of Array.from(text.normalize("NFC"))) {
    const previous = runs[runs.length - 1];

    // A joiner stays with the Indic run before it; elsewhere it is dropped.
    if (JOINERS.has(character)) {
      if (previous && previous.script !== "latin") previous.text += character;
      continue;
    }

    const script = scriptOf(character);

    if (previous && previous.script === script) {
      previous.text += character;
    } else {
      runs.push({ text: character, script });
    }
  }

  return runs;
}
