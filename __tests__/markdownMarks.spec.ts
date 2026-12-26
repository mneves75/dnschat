import { stripMarkdownMarks } from "../src/utils/markdownMarks";

describe("stripMarkdownMarks", () => {
  it.each([
    ["# **Fruits**\n> `x`", "Fruits\nx"],
    ["__Bold__ start", "Bold start"],
    ["``a`b`` and `c`", "a`b and c"],
    ["```js\nrun()\n```", "js\nrun()\n"],
    ["2*3 > 5 in a_b, issue #7", "2*3 > 5 in a_b, issue #7"],
    ["2 ** 3 and 4 ** 5", "2 ** 3 and 4 ** 5"],
    ["Use ** for powers", "Use ** for powers"],
    ["a__b__c", "a__b__c"],
    ["The ` key", "The ` key"],
  ])("turns %j into %j", (markdown, plain) => {
    expect(stripMarkdownMarks(markdown)).toBe(plain);
  });
});
