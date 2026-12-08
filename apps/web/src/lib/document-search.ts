/**
 * The floating documents' search (FloatingDocuments.svelte), run in the
 * browser as the reader types: the list is small and already on the page, so
 * there is nothing to ask a server.
 *
 * Every word of the query must appear somewhere in a document, in any order:
 * in its title, a link's words or address, or a picture's description. Case
 * and accents don't matter, so "yatu" finds "Yatú".
 */
import type { FloatingDocument } from "@/data/documents";

/** Lowercased, with accents taken off their letters. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Every piece of a document's text a reader might search it by. */
function searchable(doc: FloatingDocument): string[] {
  return [
    doc.title,
    doc.picture.alt,
    ...doc.entries.flatMap((entry) =>
      entry.kind === "link" ? [entry.label, entry.href] : [entry.alt],
    ),
  ].map(fold);
}

/** The documents matching `query`, in their own order: all of them for a
    blank query. */
export function searchDocuments(
  documents: FloatingDocument[],
  query: string,
): FloatingDocument[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return documents;
  return documents.filter((doc) => {
    const fields = searchable(doc);
    return words.every((word) => fields.some((field) => field.includes(word)));
  });
}
