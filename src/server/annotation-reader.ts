import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Decodes a protobuf text-format string literal body (without surrounding quotes),
 * including UTF-8 octal byte escapes (\344\270\255), hex escapes (\xe4), and Unicode escapes.
 */
export function decodePbtxtString(raw: string): string {
  const bytes: number[] = [];
  const pushUtf8 = (text: string) => {
    for (const b of Buffer.from(text, "utf8")) bytes.push(b);
  };

  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch !== "\\" || i + 1 >= raw.length) {
      pushUtf8(ch ?? "");
      i += 1;
      continue;
    }
    const next = raw[i + 1];
    if (next && /[0-7]/.test(next)) {
      const oct = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? next;
      bytes.push(Number.parseInt(oct, 8) & 0xff);
      i += 1 + oct.length;
      continue;
    }
    if (next === "x") {
      const hex = raw.slice(i + 2, i + 4).match(/^[0-9a-fA-F]{1,2}/)?.[0];
      if (hex) {
        bytes.push(Number.parseInt(hex, 16) & 0xff);
        i += 2 + hex.length;
        continue;
      }
    }
    if (next === "u") {
      const hex = raw.slice(i + 2, i + 6);
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        pushUtf8(String.fromCodePoint(Number.parseInt(hex, 16)));
        i += 6;
        continue;
      }
    }
    if (next === "U") {
      const hex = raw.slice(i + 2, i + 10);
      if (/^[0-9a-fA-F]{8}$/.test(hex)) {
        const cp = Number.parseInt(hex, 16);
        if (cp <= 0x10ffff) pushUtf8(String.fromCodePoint(cp));
        i += 10;
        continue;
      }
    }
    switch (next) {
      case "n":
        pushUtf8("\n");
        break;
      case "r":
        pushUtf8("\r");
        break;
      case "t":
        pushUtf8("\t");
        break;
      case '"':
        pushUtf8('"');
        break;
      case "'":
        pushUtf8("'");
        break;
      case "\\":
        pushUtf8("\\");
        break;
      default:
        pushUtf8(next ?? "");
        break;
    }
    i += 2;
  }

  return Buffer.from(bytes).toString("utf8");
}

export function parseAnnotationTitle(pbtxt: string): string | null {
  const match = /(?:^|\s)title\s*:\s*"((?:\\.|[^"\\])*)"/.exec(pbtxt);
  if (!match?.[1]) return null;
  const decoded = decodePbtxtString(match[1]).replace(/\s+/g, " ").trim();
  return decoded || null;
}

export function readLocalAnnotationTitle(brainDir: string, conversationId: string): string | null {
  if (!conversationId || /[\\/]/.test(conversationId)) return null;
  const annotationPath = join(dirname(brainDir), "annotations", `${conversationId}.pbtxt`);
  try {
    return parseAnnotationTitle(readFileSync(annotationPath, "utf8"));
  } catch {
    return null;
  }
}
