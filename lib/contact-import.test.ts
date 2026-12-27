import { describe, expect, it } from "vitest";
import { decodeList, guessMapping, parseList, parseListPhone, phoneVariants, prepareRows, rejectedCsv } from "./contact-import";

const digits = (raw: string) => {
  const r = parseListPhone(raw);
  return r.ok ? r.phone : `!${r.reason}`;
};

describe("phones as people type them in a list", () => {
  it("adds 55 to Brazilian numbers and ignores punctuation", () => {
    for (const raw of ["85999998888", "(85) 99999-8888", "085 99999-8888", "5585999998888", "+55 85 99999-8888", "0055 85 99999 8888"]) {
      expect(digits(raw)).toBe("5585999998888");
    }
    expect(digits("8532221111")).toBe("558532221111");
  });
  it("keeps the country code of numbers from abroad, and only with a +", () => {
    expect(digits("+1 415 555 2671")).toBe("14155552671");
    expect(digits("351912345678")).toBe("!invalid");
  });
  it("refuses what would send to the wrong person", () => {
    expect(digits("5,58599999888E+12")).toBe("!scientific"); // Excel rounded the number
    expect(digits("999998888")).toBe("!invalid"); // no area code
    expect(digits("85 89999-8888")).toBe("!invalid"); // 11 digits, but not a mobile
    expect(digits("00999998888")).toBe("!invalid");
    expect(digits("ligar depois")).toBe("!invalid");
    expect(digits("")).toBe("!empty");
  });
});

describe("finding a contact that already has the number", () => {
  it("covers how the number may be saved, with or without 55 and the ninth digit", () => {
    expect(phoneVariants("5585999998888").sort()).toEqual(["+5585999998888", "+558599998888", "5585999998888", "558599998888", "85999998888", "8599998888"].sort());
    expect(phoneVariants("558599998888")).toContain("5585999998888");
  });
  it("does not mix a landline with a mobile that ends the same", () => {
    expect(phoneVariants("558532221111")).not.toContain("5585932221111");
    expect(phoneVariants("5511943211234")).not.toContain("551143211234");
  });
  it("leaves numbers from abroad alone", () => {
    expect(phoneVariants("14155552671").sort()).toEqual(["+14155552671", "14155552671"]);
  });
});

describe("reading the file", () => {
  it("detects the separator, quotes and the header", () => {
    const t = parseList('Nome;Telefone\r\n"Silva; Ana";85999998888\r\n\r\nBeto;85988887777\r\n');
    expect(t.headers).toEqual(["Nome", "Telefone"]);
    expect(t.rows).toEqual([{ line: 2, cells: ["Silva; Ana", "85999998888"] }, { line: 4, cells: ["Beto", "85988887777"] }]);
    expect(parseList("nome,telefone\nAna,85999998888").rows[0].cells).toEqual(["Ana", "85999998888"]);
    expect(parseList("nome\ttelefone\nAna\t85999998888").rows[0].cells).toEqual(["Ana", "85999998888"]);
  });
  it("accepts pasted numbers without a header", () => {
    const t = parseList("85999998888\n(85) 98888-7777");
    expect(t.headers).toBeNull();
    expect(t.rows.length).toBe(2);
  });
  it("reads files saved by Excel in the old Windows encoding", () => {
    expect(decodeList(new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f]))).toBe("João");
    expect(decodeList(new TextEncoder().encode("\uFEFFJoão"))).toBe("João");
  });
});

describe("matching columns", () => {
  it("recognizes the usual names", () => {
    const t = parseList("E-mail;Nome completo;Celular;Cidade\na@x.com;Ana;85999998888;Sobral");
    expect(guessMapping(t)).toEqual({ phone: 2, name: 1, email: 0 });
  });
  it("finds the phone by its content when there is no header", () => {
    const t = parseList("Ana;85999998888\nBeto;85988887777");
    expect(guessMapping(t)).toEqual({ phone: 1, name: 0, email: null });
  });
});

describe("preparing the rows", () => {
  const t = parseList("nome;fone;email;cidade\nAna;85999998888;ANA@X.com;Sobral\nAna de novo;+55 85 99999-8888;;\nSem fone;;;\nErrado;123;;\n;85988887777;nao-e-email;");
  const r = prepareRows(t, { phone: 1, name: 0, email: 2 }, { 3: "cidade" });
  it("keeps one row per number", () => {
    expect(r.rows).toEqual([
      { line: 2, name: "Ana", phone: "5585999998888", email: "ana@x.com", fields: { cidade: "Sobral" } },
      { line: 6, name: null, phone: "5585988887777", email: null, fields: {} },
    ]);
  });
  it("treats the number with and without the ninth digit as the same person", () => {
    const same = prepareRows(parseList("558599998888\n5585999998888"), { phone: 0, name: null, email: null }, {});
    expect(same.rows.length).toBe(1);
    expect(same.rejected.map((x) => x.reason)).toEqual(["repeated"]);
  });
  it("says why each other row stayed out", () => {
    expect(r.rejected.map((x) => [x.line, x.reason])).toEqual([[3, "repeated"], [4, "empty"], [5, "invalid"]]);
  });
  it("gives the refused rows back as a file Excel opens, without running formulas", () => {
    const csv = rejectedCsv([{ line: 9, reason: "invalid", cells: ["=cmd()", 'a"b'] }], (x) => `motivo ${x}`);
    expect(csv).toBe(`\uFEFF9;motivo invalid;"'=cmd()";"a""b"\r\n`);
  });
});
