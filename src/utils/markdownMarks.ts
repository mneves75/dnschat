/**
 * Removes heading, quote, bold and code marks, for one-line previews of a reply.
 * Code and bold marks go only in pairs, as Markdown reads them, so the text
 * "2 ** 3" stays whole. Pass a short text: an unpaired mark scans to its end.
 */
export function stripMarkdownMarks(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+|^>\s?/gm, "")
    .replace(/(?<!`)(`+)(?!`)([\s\S]+?)(?<!`)\1(?!`)/g, "$2")
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "$1")
    .replace(
      /(?<![\p{L}\p{N}_])__(?=\S)(.+?)(?<=\S)__(?![\p{L}\p{N}_])/gu,
      "$1",
    );
}
