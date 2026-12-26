/**
 * Removes heading, quote, bold and code marks, for one-line previews of a reply.
 * Code and bold marks go only in pairs, as Markdown reads them, so the text
 * "2 ** 3" stays whole. A code fence line always goes, because a preview can end
 * before the closing one. Pass a short text: an unpaired mark scans to its end.
 */
export function stripMarkdownMarks(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+|^>\s?|^`{3,}[^\n`]*(?:\n|$)/gm, "")
    .replace(/(?<!`)(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])+?)(?<!`)\1(?!`)/g, "$2")
    .replace(/\*\*(?=\S)((?:(?!\*\*).)+?)(?<=\S)\*\*/g, "$1")
    .replace(
      /(?<![\p{L}\p{N}_])__(?=\S)(.+?)(?<=\S)__(?![\p{L}\p{N}_])/gu,
      "$1",
    );
}
