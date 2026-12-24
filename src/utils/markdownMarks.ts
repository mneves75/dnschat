/** Removes heading, quote, bold and code marks, for one-line previews of a reply. */
export function stripMarkdownMarks(markdown: string): string {
  return markdown.replace(/^#{1,6}\s+|^>\s?|\*\*|__|`/gm, "");
}
