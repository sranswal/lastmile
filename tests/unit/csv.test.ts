import { describe, expect, it } from "vitest";
import { csvCell, parseCsv, toCsv } from "../../src/lib/csv";

describe("CSV", () => {
  it("neutralizes spreadsheet formulas in exported cells", () => {
    for (const v of ['=HYPERLINK("x")', "+1+1", "-2", "@SUM(A1)", "\tcmd"])
      expect(csvCell(v).replace(/^"/, "").startsWith("'")).toBe(true);
    expect(csvCell("Paracetamol")).toBe("Paracetamol");
  });

  it("quotes commas, quotes, and line breaks", () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
  });

  it("round-trips through the parser", () => {
    const csv = toCsv(
      ["a", "b"],
      [
        ["x,y", 'say "hi"'],
        ["1", ""],
      ],
    );
    expect(parseCsv(csv)).toEqual([
      ["a", "b"],
      ["x,y", 'say "hi"'],
      ["1", ""],
    ]);
  });

  it("rejects an unterminated quote and skips blank lines", () => {
    expect(() => parseCsv('a,"b\n')).toThrow();
    expect(parseCsv("a,b\n\n1,2\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});
