import { extractText } from "unpdf";

/**
 * Extracts readable plain text from an uploaded ICP PDF buffer.
 */
export async function extractPdfText(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const result = await extractText(bytes, { mergePages: true });
  const raw = Array.isArray(result.text) ? result.text.join("\n\n") : result.text;
  return (raw ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
