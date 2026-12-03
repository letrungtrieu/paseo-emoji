import {
  BLACKBOARD_BOLD_MAP,
  SUPERSCRIPT_CHAR_MAP,
} from "../symbols/latex-formatting-maps";

export interface ConsumedLatexToken {
  readonly tokenText: string;
  readonly nextCursorOffset: number;
  readonly isBracedGroup: boolean;
}

export const ASCII_LETTER_PATTERN = /[A-Za-z]/;
const COMPOUND_OPERAND_PATTERN = /[\s+\-×÷·/]/;

// Reads a balanced `{...}` TeX group while ignoring escaped braces (`\{`, `\}`)
// so nested commands inside arguments stay intact.
export function readBracedGroup(
  expressionText: string,
  openBraceOffset: number,
): ConsumedLatexToken | null {
  if (expressionText[openBraceOffset] !== "{") {
    return null;
  }

  let braceDepth = 0;
  for (let scanOffset = openBraceOffset; scanOffset < expressionText.length; scanOffset += 1) {
    const scannedChar = expressionText[scanOffset];
    if (scannedChar === "\\" && scanOffset + 1 < expressionText.length) {
      scanOffset += 1;
      continue;
    }
    if (scannedChar === "{") {
      braceDepth += 1;
    } else if (scannedChar === "}") {
      braceDepth -= 1;
      if (braceDepth === 0) {
        return {
          tokenText: expressionText.slice(openBraceOffset + 1, scanOffset),
          nextCursorOffset: scanOffset + 1,
          isBracedGroup: true,
        };
      }
    }
  }
  return null;
}

// Skips optional inline spacing before a braced argument because TeX allows
// whitespace between a command name and its opening `{`.
export function readBracedArgumentAfterSpaces(
  expressionText: string,
  startOffset: number,
): ConsumedLatexToken | null {
  const argumentStartOffset = skipInlineWhitespace(expressionText, startOffset);
  return readBracedGroup(expressionText, argumentStartOffset);
}

// Reads either a braced `{...}` group or the single next non-space token,
// matching TeX argument parsing for commands like `\frac12` and `\mathbb R`.
export function readCommandArgument(
  expressionText: string,
  startOffset: number,
): ConsumedLatexToken | null {
  const argumentStartOffset = skipInlineWhitespace(expressionText, startOffset);
  if (argumentStartOffset >= expressionText.length) {
    return null;
  }

  if (expressionText[argumentStartOffset] === "{") {
    return readBracedGroup(expressionText, argumentStartOffset);
  }

  return {
    tokenText: expressionText[argumentStartOffset],
    nextCursorOffset: argumentStartOffset + 1,
    isBracedGroup: false,
  };
}

// Reads the target of `^` or `_`: a braced group, an unbraced TeX command such
// as `^\circ`, or a single immediate character without leading whitespace.
export function readScriptArgument(
  expressionText: string,
  startOffset: number,
): ConsumedLatexToken | null {
  if (startOffset >= expressionText.length) {
    return null;
  }

  if (expressionText[startOffset] === "{") {
    return readBracedGroup(expressionText, startOffset);
  }

  if (expressionText[startOffset] === "\\") {
    const commandEndOffset = readAlphabeticRunEnd(expressionText, startOffset + 1);
    if (commandEndOffset > startOffset + 1) {
      return {
        tokenText: expressionText.slice(startOffset, commandEndOffset),
        nextCursorOffset: commandEndOffset,
        isBracedGroup: false,
      };
    }
  }

  const singleChar = expressionText[startOffset];
  if (singleChar === " " || singleChar === "\t" || singleChar === "\n") {
    return null;
  }

  return {
    tokenText: singleChar,
    nextCursorOffset: startOffset + 1,
    isBracedGroup: false,
  };
}

// Scans an alphabetic TeX control-word identifier starting right after `\`.
export function readAlphabeticRunEnd(expressionText: string, startOffset: number): number {
  let scanOffset = startOffset;
  while (scanOffset < expressionText.length && ASCII_LETTER_PATTERN.test(expressionText[scanOffset])) {
    scanOffset += 1;
  }
  return scanOffset;
}

// Advances past spaces and tabs without crossing line breaks inside math blocks.
export function skipInlineWhitespace(expressionText: string, startOffset: number): number {
  let scanOffset = startOffset;
  while (
    scanOffset < expressionText.length &&
    (expressionText[scanOffset] === " " || expressionText[scanOffset] === "\t")
  ) {
    scanOffset += 1;
  }
  return scanOffset;
}

// Handles high-frequency superscript shorthands whose Unicode glyphs are
// standalone symbols rather than raised Latin characters.
export function resolveSpecialSuperscript(scriptBody: string): string | null {
  if (scriptBody === "\\circ") {
    return "°";
  }
  if (scriptBody === "\\prime") {
    return "′";
  }
  if (scriptBody === "\\dagger") {
    return "†";
  }
  if (scriptBody === "\\ast" || scriptBody === "*") {
    return "∗";
  }
  return null;
}

// Prefers precomposed Unicode cube/fourth root glyphs when available and falls
// back to a superscripted degree prefix for arbitrary nth roots.
export function formatRadicalPrefix(rootIndexText: string | null): string {
  if (!rootIndexText || rootIndexText === "2") {
    return "√";
  }
  if (rootIndexText === "3") {
    return "∛";
  }
  if (rootIndexText === "4") {
    return "∜";
  }
  const superscriptIndex = mapCharsToUnicodeScript(rootIndexText, SUPERSCRIPT_CHAR_MAP);
  return `${superscriptIndex ?? rootIndexText}√`;
}

// Converts `\mathbb` letters only when every character has an exact Unicode
// blackboard-bold glyph so unsupported symbols stay lossless.
export function convertBlackboardBold(rawLetters: string): string | null {
  const trimmedLetters = rawLetters.trim();
  if (!trimmedLetters) {
    return null;
  }

  let convertedLetters = "";
  for (const letterChar of trimmedLetters) {
    const blackboardGlyph = BLACKBOARD_BOLD_MAP[letterChar];
    if (!blackboardGlyph) {
      return null;
    }
    convertedLetters += blackboardGlyph;
  }
  return convertedLetters;
}

// Converts every non-space character in a script group to Unicode super/sub
// form, returning null if any character lacks a Unicode equivalent.
export function mapCharsToUnicodeScript(
  scriptBody: string,
  charLookup: Readonly<Record<string, string>>,
): string | null {
  if (!scriptBody) {
    return null;
  }

  let mappedText = "";
  for (const bodyChar of scriptBody) {
    if (bodyChar === " ") {
      continue;
    }
    const mappedChar = charLookup[bodyChar];
    if (!mappedChar) {
      return null;
    }
    mappedText += mappedChar;
  }
  return mappedText.length > 0 ? mappedText : null;
}

// Unescapes TeX literal punctuation inside `\text{...}` before final Markdown
// escaping runs so characters like `\_` are not double-escaped.
export function unescapeLiteralMathText(rawInnerText: string): string {
  return rawInnerText.replace(/\\([{}%&_#$])/g, "$1");
}

// Parenthesizes multi-term operands in fractions and radicals so precedence
// remains unambiguous after dropping TeX's 2D layout.
export function wrapCompoundOperand(operandText: string): string {
  return COMPOUND_OPERAND_PATTERN.test(operandText) ? `(${operandText})` : operandText;
}

// Escapes Markdown-active punctuation produced by converted math so glyphs like
// `_`, `*`, `|`, or `<b` render literally inside Paseo's Markdown view instead
// of triggering italics, table column splits, or raw HTML parsing.
export function escapeMarkdownSensitiveChars(renderedText: string): string {
  return renderedText.replace(/([_*|])|<(?=[A-Za-z/!])/g, (matchedToken) => `\\${matchedToken}`);
}
