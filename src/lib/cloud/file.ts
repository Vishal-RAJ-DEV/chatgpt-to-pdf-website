// The Storage object carries the initial label. Encode the display title so paths stay
// ASCII, including for Unicode titles. The random prefix avoids overwrites.
export const bucket = "cobalt-pdfs";
export const maxPdfBytes = 50 * 1024 * 1024;
export const maxRequestBytes = 4 * 1024 * 1024;
const objectName = /^[a-f0-9-]{36}--([a-zA-Z0-9_-]{1,512})\.pdf$/;

export function pdfName(title: string) {
  const clean = title
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.pdf$/i, "")
    .replace(/[. ]+$/, "");
  return (Array.from(clean).slice(0, 96).join("") || "Conversation") + ".pdf";
}

// Folders are logical paths within the encoded label. The storage key always
// remains one immutable object immediately below the authenticated user's ID.
export function folderPath(value: unknown = "") {
  if (typeof value !== "string") throw Error("Invalid folder.");
  if (!value.trim()) return "";
  const parts = value.split("/").map((part) => part.trim());
  const path = parts.join("/");
  if (
    parts.length > 8 ||
    parts.some(
      (part) =>
        !part ||
        part === "." ||
        part === ".." ||
        /[\\\p{Cc}\p{Cf}]/u.test(part),
    ) ||
    new TextEncoder().encode(path).length > 160
  )
    throw Error(
      "Use up to eight folder names separated by / (160 bytes total).",
    );
  return path;
}

export function newObjectName(title: string, folder = "") {
  const path = folderPath(folder);
  const encoder = new TextEncoder();
  const prefix = path ? path + "/" : "";
  let label = pdfName(title).slice(0, -4);
  while (encoder.encode(prefix + label).length > 384)
    label = Array.from(label).slice(0, -1).join("");
  const bytes = encoder.encode(prefix + label);
  const encoded = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return crypto.randomUUID() + "--" + encoded + ".pdf";
}

export function fileLabel(name: string) {
  const match = objectName.exec(name);
  if (!match) return null;
  try {
    const raw = atob(match[1].replaceAll("-", "+").replaceAll("_", "/"));
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(raw, (c) => c.charCodeAt(0)),
    );
    const parts = decoded.split("/");
    const title = pdfName(parts.pop()!);
    return { title, folder: folderPath(parts.join("/")) };
  } catch {
    return null;
  }
}

export function displayName(name: string) {
  return fileLabel(name)?.title ?? null;
}
