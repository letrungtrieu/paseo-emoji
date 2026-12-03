import {
  COMMON_FRACTION_MAP,
  DELIMITER_SIZING_COMMANDS,
  ESCAPED_MATH_PUNCTUATION,
  LITERAL_TEXT_WRAPPER_COMMANDS,
  MATH_FONT_WRAPPER_COMMANDS,
  NEGATED_RELATION_MAP,
  SUBSCRIPT_CHAR_MAP,
  SUPERSCRIPT_CHAR_MAP,
} from "../symbols/latex-formatting-maps";
import { LATEX_SYMBOL_MAP } from "../symbols/latex-symbols";
import {
  ASCII_LETTER_PATTERN,
  convertBlackboardBold,
  escapeMarkdownSensitiveChars,
  formatRadicalPrefix,
  mapCharsToUnicodeScript,
  readAlphabeticRunEnd,
  readBracedArgumentAfterSpaces,
  readBracedGroup,
  readCommandArgument,
  readScriptArgument,
  resolveSpecialSuperscript,
  skipInlineWhitespace,
  unescapeLiteralMathText,
  wrapCompoundOperand,
} from "./latex-token-readers";

export interface LatexRenderResult {
  readonly renderedText: string;
  readonly didTransform: boolean;
}

interface CommandConsumeResult extends LatexRenderResult {
  readonly nextCursorOffset: number;
}

// Cap recursive parsing so malformed deeply nested braces in streamed output
// can never overflow the client call stack.
const MAX_RECURSION_DEPTH = 8;

// Multi-row TeX environments (matrices, align blocks, cases) depend on 2D grid
// layout that inline Unicode cannot faithfully preserve, so we skip them.
const UNSUPPORTED_ENVIRONMENT_PATTERN = /\\(?:begin|end)\s*\{/;

// Converts the body of a LaTeX math expression (without surrounding delimiters)
// into Markdown-safe Unicode text and reports whether any LaTeX syntax matched.
export function renderLatexExpression(rawMathExpression: string): LatexRenderResult {
  const trimmedExpression = rawMathExpression.trim();
  if (!trimmedExpression || UNSUPPORTED_ENVIRONMENT_PATTERN.test(trimmedExpression)) {
    return { renderedText: rawMathExpression, didTransform: false };
  }

  const parsedSegment = renderExpressionSegment(trimmedExpression, 0);
  if (!parsedSegment.didTransform) {
    return { renderedText: rawMathExpression, didTransform: false };
  }

  // Collapse excess inline spaces per line while preserving explicit line
  // breaks in multi-line display equations.
  const normalizedLines = parsedSegment.renderedText
    .split("\n")
    .map((lineText) => lineText.replace(/[ \t]{2,}/g, " ").trim())
    .join("\n")
    .trim();

  if (!normalizedLines) {
    return { renderedText: rawMathExpression, didTransform: false };
  }

  return {
    renderedText: escapeMarkdownSensitiveChars(normalizedLines),
    didTransform: true,
  };
}

function renderExpressionSegment(expressionText: string, recursionDepth: number): LatexRenderResult {
  if (recursionDepth > MAX_RECURSION_DEPTH) {
    return { renderedText: expressionText, didTransform: false };
  }

  const renderedChunks: string[] = [];
  let didTransform = false;
  let cursorOffset = 0;

  while (cursorOffset < expressionText.length) {
    const currentChar = expressionText[cursorOffset];

    if (currentChar === "\\") {
      const commandOutcome = consumeLatexCommand(expressionText, cursorOffset, recursionDepth);
      renderedChunks.push(commandOutcome.renderedText);
      didTransform = didTransform || commandOutcome.didTransform;
      cursorOffset = commandOutcome.nextCursorOffset;
      continue;
    }

    if (currentChar === "^" || currentChar === "_") {
      const scriptOutcome = consumeScriptToken(expressionText, cursorOffset, recursionDepth);
      renderedChunks.push(scriptOutcome.renderedText);
      didTransform = didTransform || scriptOutcome.didTransform;
      cursorOffset = scriptOutcome.nextCursorOffset;
      continue;
    }

    // Grouping braces such as `{\rightarrow}` unwrap cleanly, but plain `{foo}`
    // never flips `didTransform` on its own so template/JSON braces stay untouched.
    if (currentChar === "{") {
      const bracedGroup = readBracedGroup(expressionText, cursorOffset);
      if (bracedGroup) {
        const innerSegment = renderExpressionSegment(bracedGroup.tokenText, recursionDepth + 1);
        renderedChunks.push(innerSegment.renderedText);
        didTransform = didTransform || innerSegment.didTransform;
        cursorOffset = bracedGroup.nextCursorOffset;
        continue;
      }
    }

    renderedChunks.push(currentChar);
    cursorOffset += 1;
  }

  return { renderedText: renderedChunks.join(""), didTransform };
}

function consumeLatexCommand(
  expressionText: string,
  backslashOffset: number,
  recursionDepth: number,
): CommandConsumeResult {
  const nextChar = expressionText[backslashOffset + 1];
  if (nextChar === undefined) {
    return { renderedText: "\\", didTransform: false, nextCursorOffset: backslashOffset + 1 };
  }

  // `\\` encodes a line break inside display math blocks.
  if (nextChar === "\\") {
    return { renderedText: "\n", didTransform: true, nextCursorOffset: backslashOffset + 2 };
  }

  if (Object.prototype.hasOwnProperty.call(ESCAPED_MATH_PUNCTUATION, nextChar)) {
    return {
      renderedText: ESCAPED_MATH_PUNCTUATION[nextChar],
      didTransform: true,
      nextCursorOffset: backslashOffset + 2,
    };
  }

  if (!ASCII_LETTER_PATTERN.test(nextChar)) {
    return {
      renderedText: `\\${nextChar}`,
      didTransform: false,
      nextCursorOffset: backslashOffset + 2,
    };
  }

  const commandEndOffset = readAlphabeticRunEnd(expressionText, backslashOffset + 1);
  const latexCommandName = expressionText.slice(backslashOffset + 1, commandEndOffset);

  if (DELIMITER_SIZING_COMMANDS.has(latexCommandName)) {
    const afterWhitespaceOffset = skipInlineWhitespace(expressionText, commandEndOffset);
    // TeX uses `\left.` and `\right.` as invisible balancing delimiters.
    const nextCursorOffset =
      expressionText[afterWhitespaceOffset] === "." ? afterWhitespaceOffset + 1 : commandEndOffset;
    return { renderedText: "", didTransform: true, nextCursorOffset };
  }

  if (latexCommandName === "not") {
    const negatedOutcome = consumeNegatedRelation(expressionText, commandEndOffset);
    if (negatedOutcome) {
      return negatedOutcome;
    }
  }

  if (latexCommandName === "mathbb") {
    const targetToken = readCommandArgument(expressionText, commandEndOffset);
    if (targetToken) {
      const convertedBlackboard = convertBlackboardBold(targetToken.tokenText);
      if (convertedBlackboard !== null) {
        return {
          renderedText: convertedBlackboard,
          didTransform: true,
          nextCursorOffset: targetToken.nextCursorOffset,
        };
      }
    }
  }

  if (latexCommandName === "frac" || latexCommandName === "dfrac" || latexCommandName === "tfrac") {
    const fractionOutcome = consumeFractionCommand(expressionText, commandEndOffset, recursionDepth);
    if (fractionOutcome) {
      return fractionOutcome;
    }
  }

  if (latexCommandName === "sqrt") {
    const sqrtOutcome = consumeSqrtCommand(expressionText, commandEndOffset, recursionDepth);
    if (sqrtOutcome) {
      return sqrtOutcome;
    }
  }

  if (LITERAL_TEXT_WRAPPER_COMMANDS.has(latexCommandName)) {
    const textArgument = readBracedArgumentAfterSpaces(expressionText, commandEndOffset);
    if (textArgument) {
      return {
        renderedText: unescapeLiteralMathText(textArgument.tokenText),
        didTransform: true,
        nextCursorOffset: textArgument.nextCursorOffset,
      };
    }
  }

  if (MATH_FONT_WRAPPER_COMMANDS.has(latexCommandName)) {
    const fontArgument = readBracedArgumentAfterSpaces(expressionText, commandEndOffset);
    if (fontArgument) {
      const innerRendered = renderExpressionSegment(fontArgument.tokenText, recursionDepth + 1);
      return {
        renderedText: innerRendered.renderedText,
        didTransform: true,
        nextCursorOffset: fontArgument.nextCursorOffset,
      };
    }
  }

  if (Object.prototype.hasOwnProperty.call(LATEX_SYMBOL_MAP, latexCommandName)) {
    return {
      renderedText: LATEX_SYMBOL_MAP[latexCommandName],
      didTransform: true,
      nextCursorOffset: commandEndOffset,
    };
  }

  // Preserve unrecognized macros untouched so custom TeX commands are never
  // stripped or partially mangled.
  return {
    renderedText: `\\${latexCommandName}`,
    didTransform: false,
    nextCursorOffset: commandEndOffset,
  };
}

// Combines `\not` with a following comparison symbol or relation command into a
// single negated Unicode glyph (such as `\not\in` -> `∉`).
function consumeNegatedRelation(
  expressionText: string,
  commandEndOffset: number,
): CommandConsumeResult | null {
  const relationStartOffset = skipInlineWhitespace(expressionText, commandEndOffset);
  const firstRelationChar = expressionText[relationStartOffset];
  if (!firstRelationChar) {
    return null;
  }

  if (firstRelationChar === "\\") {
    const relationEndOffset = readAlphabeticRunEnd(expressionText, relationStartOffset + 1);
    const targetCommandName = expressionText.slice(relationStartOffset + 1, relationEndOffset);
    if (Object.prototype.hasOwnProperty.call(NEGATED_RELATION_MAP, targetCommandName)) {
      return {
        renderedText: NEGATED_RELATION_MAP[targetCommandName],
        didTransform: true,
        nextCursorOffset: relationEndOffset,
      };
    }
    return null;
  }

  if (Object.prototype.hasOwnProperty.call(NEGATED_RELATION_MAP, firstRelationChar)) {
    return {
      renderedText: NEGATED_RELATION_MAP[firstRelationChar],
      didTransform: true,
      nextCursorOffset: relationStartOffset + 1,
    };
  }

  return null;
}

// Renders `\frac{num}{den}` using precomposed vulgar fractions when possible,
// falling back to parenthesized inline division for compound operands.
function consumeFractionCommand(
  expressionText: string,
  commandEndOffset: number,
  recursionDepth: number,
): CommandConsumeResult | null {
  const numeratorToken = readCommandArgument(expressionText, commandEndOffset);
  if (!numeratorToken) {
    return null;
  }
  const denominatorToken = readCommandArgument(expressionText, numeratorToken.nextCursorOffset);
  if (!denominatorToken) {
    return null;
  }

  const vulgarKey = `${numeratorToken.tokenText.trim()}/${denominatorToken.tokenText.trim()}`;
  if (Object.prototype.hasOwnProperty.call(COMMON_FRACTION_MAP, vulgarKey)) {
    return {
      renderedText: COMMON_FRACTION_MAP[vulgarKey],
      didTransform: true,
      nextCursorOffset: denominatorToken.nextCursorOffset,
    };
  }

  const renderedNumerator = renderExpressionSegment(numeratorToken.tokenText, recursionDepth + 1)
    .renderedText.trim();
  const renderedDenominator = renderExpressionSegment(denominatorToken.tokenText, recursionDepth + 1)
    .renderedText.trim();

  return {
    renderedText: `${wrapCompoundOperand(renderedNumerator)}/${wrapCompoundOperand(renderedDenominator)}`,
    didTransform: true,
    nextCursorOffset: denominatorToken.nextCursorOffset,
  };
}

// Renders `\sqrt{x}` and optional nth roots `\sqrt[n]{x}` with parenthesized
// grouping whenever the radicand contains spaces or binary operators.
function consumeSqrtCommand(
  expressionText: string,
  commandEndOffset: number,
  recursionDepth: number,
): CommandConsumeResult | null {
  let argumentStartOffset = skipInlineWhitespace(expressionText, commandEndOffset);
  let rootIndexText: string | null = null;

  if (expressionText[argumentStartOffset] === "[") {
    const closingBracketOffset = expressionText.indexOf("]", argumentStartOffset + 1);
    if (closingBracketOffset !== -1) {
      rootIndexText = expressionText.slice(argumentStartOffset + 1, closingBracketOffset).trim();
      argumentStartOffset = closingBracketOffset + 1;
    }
  }

  const radicandToken = readCommandArgument(expressionText, argumentStartOffset);
  if (!radicandToken) {
    return null;
  }

  const renderedRadicand = renderExpressionSegment(radicandToken.tokenText, recursionDepth + 1)
    .renderedText.trim();

  return {
    renderedText: `${formatRadicalPrefix(rootIndexText)}${wrapCompoundOperand(renderedRadicand)}`,
    didTransform: true,
    nextCursorOffset: radicandToken.nextCursorOffset,
  };
}

function consumeScriptToken(
  expressionText: string,
  scriptOffset: number,
  recursionDepth: number,
): CommandConsumeResult {
  const scriptOperator = expressionText[scriptOffset];
  const isSuperscript = scriptOperator === "^";
  const argumentToken = readScriptArgument(expressionText, scriptOffset + 1);

  if (!argumentToken) {
    return { renderedText: scriptOperator, didTransform: false, nextCursorOffset: scriptOffset + 1 };
  }

  // Prevent snake_case identifiers like `$my_var$` from being misread as a
  // single-character subscript when unbraced and followed by more letters.
  if (!argumentToken.isBracedGroup && !argumentToken.tokenText.startsWith("\\")) {
    const trailingChar = expressionText[argumentToken.nextCursorOffset];
    if (trailingChar !== undefined && ASCII_LETTER_PATTERN.test(trailingChar)) {
      return {
        renderedText: scriptOperator,
        didTransform: false,
        nextCursorOffset: scriptOffset + 1,
      };
    }
  }

  const trimmedScriptBody = argumentToken.tokenText.trim();
  if (isSuperscript) {
    const specialSuperscriptGlyph = resolveSpecialSuperscript(trimmedScriptBody);
    if (specialSuperscriptGlyph !== null) {
      return {
        renderedText: specialSuperscriptGlyph,
        didTransform: true,
        nextCursorOffset: argumentToken.nextCursorOffset,
      };
    }
  }

  const renderedBody = renderExpressionSegment(trimmedScriptBody, recursionDepth + 1)
    .renderedText.trim();
  const charLookup = isSuperscript ? SUPERSCRIPT_CHAR_MAP : SUBSCRIPT_CHAR_MAP;
  const unicodeScript = mapCharsToUnicodeScript(renderedBody, charLookup);

  if (unicodeScript !== null) {
    return {
      renderedText: unicodeScript,
      didTransform: true,
      nextCursorOffset: argumentToken.nextCursorOffset,
    };
  }

  // Only braced LaTeX groups fall back to parenthesized script syntax so plain
  // unbraced underscores are never altered without an exact Unicode mapping.
  if (argumentToken.isBracedGroup) {
    return {
      renderedText: `${scriptOperator}(${renderedBody})`,
      didTransform: true,
      nextCursorOffset: argumentToken.nextCursorOffset,
    };
  }

  return {
    renderedText: scriptOperator,
    didTransform: false,
    nextCursorOffset: scriptOffset + 1,
  };
}
