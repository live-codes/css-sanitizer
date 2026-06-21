// CSS Sanitizer — single-pass character scanner
// Tracks string/comment/paren/brace context and decodes CSS escapes
// to identify and strip dangerous patterns.

// ===== Types =====

export interface SanitizeOptions {
  /** Additional at-rule names to strip (without @ prefix). */
  blocklistAtRules?: string[];
  /** Additional property names to strip. */
  blocklistProperties?: string[];
}

// ===== Constants =====

const DEFAULT_STRIP_AT_RULES = ["import", "charset", "namespace"];
const DEFAULT_STRIP_PROPERTIES = ["behavior", "-moz-binding"];

// ===== Character classification =====

function isWhitespace(c: string): boolean {
  return c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
}

function isHexDigit(c: string): boolean {
  const code = c.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 70) || // A-F
    (code >= 97 && code <= 102) // a-f
  );
}

function isIdentChar(c: string): boolean {
  const code = c.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 45 || // -
    code === 95 || // _
    code === 92 || // \
    code >= 128 // non-ASCII
  );
}

function isIdentStart(c: string, nextC: string): boolean {
  const code = c.charCodeAt(0);
  // Letter, underscore, non-ASCII, or escape
  if (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code >= 128 ||
    code === 92 // \
  ) {
    return true;
  }
  // Hyphen: starts an ident only if followed by -, letter, _, non-ASCII, or escape
  // (not if followed by a digit, which would be a number like -10)
  if (c === "-") {
    const nextCode = nextC.charCodeAt(0);
    return (
      nextC === "-" ||
      nextC === "\\" ||
      nextCode === 95 ||
      nextCode >= 128 ||
      (nextCode >= 65 && nextCode <= 90) ||
      (nextCode >= 97 && nextCode <= 122)
    );
  }
  return false;
}

// ===== Escape handling =====

function readEscape(chars: string, i: number): { char: string; next: number } | null {
  // chars[i] === '\\'
  const n = chars.length;
  if (i + 1 >= n) return null;
  const c = chars[i + 1];
  if (c === "\n" || c === "\r" || c === "\f") return null;

  // Hex escape: 1-6 hex digits
  if (isHexDigit(c)) {
    let hex = "";
    let j = i + 1;
    while (j < n && hex.length < 6 && isHexDigit(chars[j])) {
      hex += chars[j];
      j++;
    }
    // Consume one whitespace char after hex
    if (j < n && isWhitespace(chars[j])) {
      j++;
    }
    const code = parseInt(hex, 16);
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
      return { char: "\ufffd", next: j };
    }
    return { char: String.fromCodePoint(code), next: j };
  }

  // Any other char: literal
  return { char: c, next: i + 2 };
}

// ===== Helper functions (exported for testing) =====

export function readIdent(
  chars: string,
  i: number,
): { raw: string; decoded: string; next: number } {
  const start = i;
  let decoded = "";
  const n = chars.length;

  while (i < n) {
    const c = chars[i];
    if (c === "\\") {
      const result = readEscape(chars, i);
      if (result) {
        decoded += result.char;
        i = result.next;
      } else {
        // Invalid escape — include backslash as literal and stop
        decoded += c;
        i++;
        break;
      }
    } else if (isIdentChar(c)) {
      decoded += c;
      i++;
    } else {
      break;
    }
  }

  return { raw: chars.slice(start, i), decoded, next: i };
}

export function readString(chars: string, i: number, quote: string): { raw: string; next: number } {
  const start = i;
  const n = chars.length;
  i++; // skip opening quote

  while (i < n) {
    const c = chars[i];
    if (c === "\\") {
      if (i + 1 < n) {
        if (isHexDigit(chars[i + 1])) {
          // Hex escape: skip 1-6 hex digits + optional whitespace
          let j = i + 1;
          while (j < n && j - (i + 1) < 6 && isHexDigit(chars[j])) j++;
          if (j < n && isWhitespace(chars[j])) j++;
          i = j;
        } else {
          i += 2;
        }
      } else {
        i++;
      }
    } else if (c === quote) {
      i++;
      break;
    } else if (c === "\n") {
      // Unterminated string (newline without escape)
      break;
    } else {
      i++;
    }
  }

  return { raw: chars.slice(start, i), next: i };
}

export function skipComment(chars: string, i: number): number {
  // chars[i] === '/', chars[i+1] === '*'
  const n = chars.length;
  i += 2;
  while (i < n) {
    if (chars[i] === "*" && i + 1 < n && chars[i + 1] === "/") {
      return i + 2;
    }
    i++;
  }
  return n;
}

export function skipBalancedParens(chars: string, i: number): number {
  // chars[i] === '('
  const n = chars.length;
  let depth = 1;
  i++;

  while (i < n && depth > 0) {
    const c = chars[i];
    if (c === '"' || c === "'") {
      i = readString(chars, i, c).next;
    } else if (c === "/" && i + 1 < n && chars[i + 1] === "*") {
      i = skipComment(chars, i);
    } else if (c === "(") {
      depth++;
      i++;
    } else if (c === ")") {
      depth--;
      i++;
    } else {
      i++;
    }
  }

  return i;
}

// ===== Internal helpers =====

function skipBlock(chars: string, i: number): number {
  // chars[i] === '{'
  const n = chars.length;
  let depth = 1;
  i++;

  while (i < n && depth > 0) {
    const c = chars[i];
    if (c === '"' || c === "'") {
      i = readString(chars, i, c).next;
    } else if (c === "/" && i + 1 < n && chars[i + 1] === "*") {
      i = skipComment(chars, i);
    } else if (c === "{") {
      depth++;
      i++;
    } else if (c === "}") {
      depth--;
      i++;
    } else {
      i++;
    }
  }

  return i;
}

function skipAtRule(chars: string, i: number): number {
  const n = chars.length;
  let parenDepth = 0;
  while (i < n) {
    const c = chars[i];
    if (c === '"' || c === "'") {
      i = readString(chars, i, c).next;
    } else if (c === "/" && i + 1 < n && chars[i + 1] === "*") {
      i = skipComment(chars, i);
    } else if (c === "(") {
      parenDepth++;
      i++;
    } else if (c === ")") {
      if (parenDepth > 0) parenDepth--;
      i++;
    } else if (parenDepth === 0 && c === "{") {
      return skipBlock(chars, i);
    } else if (parenDepth === 0 && (c === ";" || c === "}")) {
      return c === ";" ? i + 1 : i;
    } else {
      i++;
    }
  }
  return n;
}

function skipDeclaration(chars: string, i: number): number {
  const n = chars.length;
  let parenDepth = 0;
  while (i < n) {
    const c = chars[i];
    if (c === '"' || c === "'") {
      i = readString(chars, i, c).next;
    } else if (c === "/" && i + 1 < n && chars[i + 1] === "*") {
      i = skipComment(chars, i);
    } else if (c === "(") {
      parenDepth++;
      i++;
    } else if (c === ")") {
      if (parenDepth > 0) parenDepth--;
      i++;
    } else if (parenDepth === 0 && c === "{") {
      i = skipBlock(chars, i);
    } else if (parenDepth === 0 && (c === ";" || c === "}")) {
      return c === ";" ? i + 1 : i;
    } else {
      i++;
    }
  }
  return n;
}

function findDeclEndOrBlock(chars: string, i: number): string | null {
  const n = chars.length;
  let parenDepth = 0;
  while (i < n) {
    const c = chars[i];
    if (c === '"' || c === "'") {
      i = readString(chars, i, c).next;
    } else if (c === "/" && i + 1 < n && chars[i + 1] === "*") {
      i = skipComment(chars, i);
    } else if (c === "(") {
      parenDepth++;
      i++;
    } else if (c === ")") {
      if (parenDepth > 0) parenDepth--;
      i++;
    } else if (parenDepth === 0 && (c === ";" || c === "}" || c === "{")) {
      return c;
    } else {
      i++;
    }
  }
  return null;
}

function peekNextNonWs(chars: string, i: number): string {
  const n = chars.length;
  while (i < n && isWhitespace(chars[i])) i++;
  return i < n ? chars[i] : "";
}

function isDataUrl(chars: string, parenPos: number): boolean {
  // chars[parenPos] === '('
  const n = chars.length;
  let j = parenPos + 1;
  while (j < n && isWhitespace(chars[j])) j++;
  if (j < n && (chars[j] === '"' || chars[j] === "'")) j++;
  const prefix = "data:";
  if (j + prefix.length > n) return false;
  for (let k = 0; k < prefix.length; k++) {
    if (chars[j + k].toLowerCase() !== prefix[k]) return false;
  }
  return true;
}

function shouldStripFunction(name: string, chars: string, i: number): boolean {
  // i is position after identifier; next non-ws char should be '('
  const n = chars.length;
  let j = i;
  while (j < n && isWhitespace(chars[j])) j++;
  if (j >= n || chars[j] !== "(") return false;
  if (name === "expression") return true;
  if (name === "url") return !isDataUrl(chars, j);
  return false;
}

// ===== Preprocessing =====

function preprocess(css: string): string {
  return css
    .replace(/\r\n/g, "\n")
    .replace(/[\r\f]/g, "\n")
    .replaceAll("\u0000", "\ufffd");
}

// ===== Main scanner =====

export function sanitizeCSS(css: string, options?: SanitizeOptions): string {
  const chars = preprocess(css);
  const n = chars.length;
  const out: string[] = [];

  const stripAtRules = new Set(DEFAULT_STRIP_AT_RULES);
  const stripProperties = new Set(DEFAULT_STRIP_PROPERTIES);
  if (options?.blocklistAtRules) {
    for (const rule of options.blocklistAtRules) {
      stripAtRules.add(rule.toLowerCase());
    }
  }
  if (options?.blocklistProperties) {
    for (const prop of options.blocklistProperties) {
      stripProperties.add(prop.toLowerCase());
    }
  }

  let i = 0;
  let braceDepth = 0;
  let parenDepth = 0;
  let pendingWS = false;
  let atDeclStart = true;

  // Declaration tracking for empty-declaration removal
  let declState: "none" | "property" | "value" = "none";
  let declStartOutLen = 0;
  let valueStartOutLen = 0;

  const flushWS = () => {
    if (pendingWS) {
      out.push(" ");
      pendingWS = false;
    }
  };
  const discardWS = () => {
    pendingWS = false;
  };

  const checkEmptyDecl = (): boolean => {
    const valueStr = out.slice(valueStartOutLen).join("").trim();
    return valueStr === "" || /^!\s*important$/i.test(valueStr);
  };

  while (i < n) {
    const c = chars[i];

    // Whitespace
    if (isWhitespace(c)) {
      pendingWS = true;
      i++;
      continue;
    }

    // Comment — strip all comments (they can obscure attacks)
    if (c === "/" && i + 1 < n && chars[i + 1] === "*") {
      i = skipComment(chars, i);
      continue;
    }

    // String — preserve as-is (url() inside a string is just text)
    if (c === '"' || c === "'") {
      const result = readString(chars, i, c);
      flushWS();
      out.push(result.raw);
      i = result.next;
      atDeclStart = false;
      continue;
    }

    // Inside function arguments — still check for url()/expression() nesting
    // (strings and comments already handled above)
    if (parenDepth > 0) {
      const nextC = i + 1 < n ? chars[i + 1] : "";
      if (isIdentStart(c, nextC)) {
        const identResult = readIdent(chars, i);
        if (identResult.next === i) {
          flushWS();
          out.push(c);
          i++;
          continue;
        }
        const name = identResult.decoded.toLowerCase();
        i = identResult.next;
        if (shouldStripFunction(name, chars, i)) {
          let j = i;
          while (j < n && isWhitespace(chars[j])) j++;
          i = skipBalancedParens(chars, j);
        } else {
          flushWS();
          out.push(identResult.raw);
        }
        continue;
      }
      flushWS();
      out.push(c);
      if (c === "(") parenDepth++;
      else if (c === ")") parenDepth--;
      i++;
      continue;
    }

    // parenDepth === 0, not in string/comment

    // At-keyword
    if (c === "@") {
      const identResult = readIdent(chars, i + 1);
      const name = identResult.decoded.toLowerCase();
      i = identResult.next;

      if (stripAtRules.has(name)) {
        // Strip the entire at-rule (prelude + optional block)
        i = skipAtRule(chars, i);
      } else {
        flushWS();
        out.push("@" + identResult.raw);
        atDeclStart = false;
      }
      continue;
    }

    // Identifier
    const nextC = i + 1 < n ? chars[i + 1] : "";
    if (isIdentStart(c, nextC)) {
      const identResult = readIdent(chars, i);
      if (identResult.next === i) {
        // Nothing read (invalid escape at start) — treat as regular char
        flushWS();
        out.push(c);
        i++;
        atDeclStart = false;
        continue;
      }

      const name = identResult.decoded.toLowerCase();
      i = identResult.next;
      const nextNonWs = peekNextNonWs(chars, i);

      // Function check
      if (nextNonWs === "(") {
        if (shouldStripFunction(name, chars, i)) {
          // Find the ( and skip balanced parens
          let j = i;
          while (j < n && isWhitespace(chars[j])) j++;
          i = skipBalancedParens(chars, j);
          // Don't emit anything; pendingWS remains for cleanup
        } else {
          flushWS();
          out.push(identResult.raw);
          // ( will be handled by main loop
        }
        atDeclStart = false;
        continue;
      }

      // Property check
      if (atDeclStart && braceDepth > 0 && nextNonWs === ":") {
        if (stripProperties.has(name)) {
          // Check if it's a declaration (; or }) or a selector ({ first)
          const endType = findDeclEndOrBlock(chars, i);
          if (endType === "{") {
            // Selector, not a declaration — emit as regular ident
            flushWS();
            out.push(identResult.raw);
            atDeclStart = false;
          } else {
            // Blocklisted property declaration — skip entirely
            i = skipDeclaration(chars, i);
            atDeclStart = true;
            declState = "none";
          }
        } else {
          // Non-blocklisted property — start tracking for empty-decl removal
          declStartOutLen = out.length;
          flushWS();
          out.push(identResult.raw);
          declState = "property";
          atDeclStart = false;
        }
        continue;
      }

      // Regular identifier (selector, value, etc.)
      flushWS();
      out.push(identResult.raw);
      atDeclStart = false;
      continue;
    }

    // Structural characters (parenDepth === 0)

    if (c === "{") {
      declState = "none";
      flushWS();
      out.push("{");
      braceDepth++;
      atDeclStart = true;
      i++;
      continue;
    }

    if (c === "}") {
      if (declState === "value" || declState === "property") {
        if (checkEmptyDecl()) {
          out.length = declStartOutLen;
        }
      }
      declState = "none";
      discardWS();
      out.push("}");
      if (braceDepth > 0) braceDepth--;
      atDeclStart = true;
      i++;
      continue;
    }

    if (c === ";") {
      if (declState === "value") {
        if (checkEmptyDecl()) {
          out.length = declStartOutLen;
          declState = "none";
          atDeclStart = true;
          i++;
          continue;
        }
      } else if (declState === "property") {
        // Malformed — property without value
        declState = "none";
      }
      discardWS();
      out.push(";");
      atDeclStart = true;
      i++;
      continue;
    }

    if (c === ":") {
      if (declState === "property") {
        flushWS();
        out.push(":");
        valueStartOutLen = out.length;
        declState = "value";
      } else {
        flushWS();
        out.push(":");
        atDeclStart = false;
      }
      i++;
      continue;
    }

    if (c === "(") {
      flushWS();
      out.push("(");
      parenDepth++;
      atDeclStart = false;
      i++;
      continue;
    }

    if (c === ")") {
      flushWS();
      out.push(")");
      atDeclStart = false;
      i++;
      continue;
    }

    // Any other character (delim, digit, #, etc.)
    flushWS();
    out.push(c);
    atDeclStart = false;
    i++;
  }

  // Handle EOF inside a declaration
  if (declState === "value" && checkEmptyDecl()) {
    out.length = declStartOutLen;
  }

  return out.join("").trim();
}
