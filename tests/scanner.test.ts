import { expect, test, describe } from "vite-plus/test";
import { readIdent, readString, skipComment, skipBalancedParens } from "../src/scanner.ts";

describe("readIdent", () => {
  test("basic identifier", () => {
    const result = readIdent("color", 0);
    expect(result.raw).toBe("color");
    expect(result.decoded).toBe("color");
    expect(result.next).toBe(5);
  });

  test("stops at non-ident char", () => {
    const result = readIdent("color:red", 0);
    expect(result.raw).toBe("color");
    expect(result.next).toBe(5);
  });

  test("vendor prefix", () => {
    const result = readIdent("-webkit-transform", 0);
    expect(result.raw).toBe("-webkit-transform");
    expect(result.decoded).toBe("-webkit-transform");
  });

  test("custom property", () => {
    const result = readIdent("--my-var", 0);
    expect(result.raw).toBe("--my-var");
    expect(result.decoded).toBe("--my-var");
  });

  test("hex escape decodes to character", () => {
    // \62 = 'b'
    const result = readIdent("\\62 ehavior", 0);
    expect(result.raw).toBe("\\62 ehavior");
    expect(result.decoded).toBe("behavior");
  });

  test("hex escape with single trailing space consumed", () => {
    // \62 ehavior — one space consumed by escape, then 'ehavior' continues
    const result = readIdent("\\62 ehavior", 0);
    expect(result.raw).toBe("\\62 ehavior");
    expect(result.decoded).toBe("behavior");
  });

  test("hex escape with two spaces — second space ends ident", () => {
    // \62  ehavior — only one space consumed, second space terminates ident
    const result = readIdent("\\62  ehavior", 0);
    expect(result.raw).toBe("\\62 ");
    expect(result.decoded).toBe("b");
  });

  test("hex escape consumes max 6 hex digits", () => {
    // \62e is a 3-digit hex escape (U+062E = خ), not \62 + 'e'
    const result = readIdent("\\62ehavior", 0);
    expect(result.decoded).toBe("\u062Ehavior");
  });

  test("escaped url keyword", () => {
    // ur\6c = 'url'
    const result = readIdent("ur\\6c", 0);
    expect(result.raw).toBe("ur\\6c");
    expect(result.decoded).toBe("url");
  });

  test("escaped at-rule name", () => {
    // \69 mport = 'import'
    const result = readIdent("\\69 mport", 0);
    expect(result.raw).toBe("\\69 mport");
    expect(result.decoded).toBe("import");
  });

  test("non-hex escape is literal char", () => {
    // \g = 'g'
    const result = readIdent("\\g", 0);
    expect(result.raw).toBe("\\g");
    expect(result.decoded).toBe("g");
  });

  test("escaped backslash", () => {
    const result = readIdent("\\\\", 0);
    expect(result.raw).toBe("\\\\");
    expect(result.decoded).toBe("\\");
  });

  test("6-digit hex escape", () => {
    // \000041 = 'A'
    const result = readIdent("\\000041", 0);
    expect(result.decoded).toBe("A");
  });

  test("null escape becomes replacement char", () => {
    // \0 = U+FFFD
    const result = readIdent("\\0 ", 0);
    expect(result.decoded).toBe("\ufffd");
  });

  test("surrogate codepoint becomes replacement char", () => {
    // \D800 = U+FFFD
    const result = readIdent("\\D800 ", 0);
    expect(result.decoded).toBe("\ufffd");
  });

  test("non-ASCII characters", () => {
    const result = readIdent("café", 0);
    expect(result.raw).toBe("café");
    expect(result.decoded).toBe("café");
  });

  test("backslash at EOF included as literal", () => {
    const result = readIdent("\\", 0);
    expect(result.raw).toBe("\\");
    expect(result.decoded).toBe("\\");
    expect(result.next).toBe(1);
  });

  test("backslash followed by newline stops ident", () => {
    const result = readIdent("color\\\n", 0);
    expect(result.raw).toBe("color\\");
    expect(result.decoded).toBe("color\\");
    expect(result.next).toBe(6);
  });
});

describe("readString", () => {
  test("double-quoted string", () => {
    const result = readString('"hello"', 0, '"');
    expect(result.raw).toBe('"hello"');
    expect(result.next).toBe(7);
  });

  test("single-quoted string", () => {
    const result = readString("'hello'", 0, "'");
    expect(result.raw).toBe("'hello'");
    expect(result.next).toBe(7);
  });

  test("escaped quote inside string", () => {
    const result = readString('"say \\"hi\\""', 0, '"');
    expect(result.raw).toBe('"say \\"hi\\""');
    expect(result.next).toBe(12);
  });

  test("escaped backslash inside string", () => {
    const result = readString('"a\\\\b"', 0, '"');
    expect(result.raw).toBe('"a\\\\b"');
    expect(result.next).toBe(6);
  });

  test("hex escape inside string", () => {
    const result = readString('"\\41 "', 0, '"');
    expect(result.next).toBe(6);
  });

  test("unterminated string at EOF", () => {
    const result = readString('"hello', 0, '"');
    expect(result.raw).toBe('"hello');
    expect(result.next).toBe(6);
  });

  test("unterminated string at newline", () => {
    const result = readString('"hello\nworld"', 0, '"');
    expect(result.raw).toBe('"hello');
    expect(result.next).toBe(6);
  });

  test("empty string", () => {
    const result = readString('""', 0, '"');
    expect(result.raw).toBe('""');
    expect(result.next).toBe(2);
  });

  test("string containing parens and braces", () => {
    const result = readString('"url({})"', 0, '"');
    expect(result.raw).toBe('"url({})"');
    expect(result.next).toBe(9);
  });

  test("string containing semicolon", () => {
    const result = readString('"a;b"', 0, '"');
    expect(result.raw).toBe('"a;b"');
    expect(result.next).toBe(5);
  });
});

describe("skipComment", () => {
  test("normal comment", () => {
    expect(skipComment("/* hello */", 0)).toBe(11);
  });

  test("empty comment", () => {
    expect(skipComment("/**/", 0)).toBe(4);
  });

  test("comment with asterisks inside", () => {
    expect(skipComment("/* a ** b */", 0)).toBe(12);
  });

  test("unterminated comment at EOF", () => {
    expect(skipComment("/* hello", 0)).toBe(8);
  });

  test("comment containing slash", () => {
    expect(skipComment("/* a/b */", 0)).toBe(9);
  });

  test("comment containing string-like content", () => {
    expect(skipComment('/* "hello" */', 0)).toBe(13);
  });
});

describe("skipBalancedParens", () => {
  test("simple parens", () => {
    expect(skipBalancedParens("(hello)", 0)).toBe(7);
  });

  test("empty parens", () => {
    expect(skipBalancedParens("()", 0)).toBe(2);
  });

  test("nested parens", () => {
    expect(skipBalancedParens("(a(b)c)", 0)).toBe(7);
  });

  test("deeply nested parens", () => {
    expect(skipBalancedParens("(((x)))", 0)).toBe(7);
  });

  test("parens with string containing close paren", () => {
    expect(skipBalancedParens('(a")"b)', 0)).toBe(7);
  });

  test("parens with comment inside", () => {
    expect(skipBalancedParens("(a/*)*/b)", 0)).toBe(9);
  });

  test("unterminated parens at EOF", () => {
    expect(skipBalancedParens("(abc", 0)).toBe(4);
  });

  test("parens with semicolon inside", () => {
    expect(skipBalancedParens("(a;b)", 0)).toBe(5);
  });

  test("parens with braces inside", () => {
    expect(skipBalancedParens("(a{b}c)", 0)).toBe(7);
  });

  test("parens with at-sign inside", () => {
    expect(skipBalancedParens("(@media)", 0)).toBe(8);
  });
});
