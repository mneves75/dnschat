import { stripMarkdownMarks } from "../src/utils/markdownMarks";

describe("stripMarkdownMarks", () => {
  it.each([
    ["# **Fruits**\n> `x`", "Fruits\nx"],
    ["__Bold__ start", "Bold start"],
    ["2*3 > 5 in a_b, issue #7", "2*3 > 5 in a_b, issue #7"],
  ])("turns %j into %j", (markdown, plain) => {
    expect(stripMarkdownMarks(markdown)).toBe(plain);
  });
});
