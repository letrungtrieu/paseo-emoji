import { renderLatexExpression } from "./latex-expression";

export interface MarkdownMathRenderOptions {
  readonly phase?: "streaming" | "complete";
}

export interface MarkdownMathRenderResult {
  readonly text: string;
  readonly changed: boolean;
}

interface FenceOpening {
  readonly fenceChar: "`" | "~";
  readonly fenceLength: number;
  readonly nextLineOffset: number;
}

const ASCII_DIGIT_PATTERN = /[0-9]/;
const ASCII_ALPHANUMERIC_PATTERN = /[A-Za-z0-9]/;
const INLINE_WHITESPACE_PATTERN = /[ \t]/;

// Transforms LaTeX math segments (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) in
// an assistant's Markdown reply into plain Unicode while keeping fenced code
// blocks, inline code spans, prices, and shell variables intact.
export function renderMarkdownSpecialCharacters(
  rawMarkdownText: string,
  options: MarkdownMathRenderOptions = {},
): MarkdownMathRenderResult {
  // Fast path avoids scanning and string allocations for the majority of
  // messages that contain no LaTeX math delimiters at all.
  if (
    !rawMarkdownText.includes("$") &&
    !rawMarkdownText.includes("\\(") &&
    !rawMarkdownText.includes("\\[")
  ) {
    return { text: rawMarkdownText, changed: false };
  }

  const streamPhase = options.phase ?? "complete";
  const outputChunks: string[] = [];
  let hasTransformedSegment = false;
  let cursorOffset = 0;

  while (cursorOffset < rawMarkdownText.length) {
    const isAtLineStart = cursorOffset === 0 || rawMarkdownText[cursorOffset - 1] === "\n";

    // Preserve fenced code blocks verbatim, including unclosed blocks still
    // being streamed so code examples never flicker as transformed math.
    if (isAtLineStart) {
      const fenceOpening = matchFenceOpening(rawMarkdownText, cursorOffset);
      if (fenceOpening) {
        const fenceEndOffset = findFenceClosingEnd(rawMarkdownText, fenceOpening);
        outputChunks.push(rawMarkdownText.slice(cursorOffset, fenceEndOffset));
        cursorOffset = fenceEndOffset;
        continue;
      }
    }

    const currentChar = rawMarkdownText[cursorOffset];

    // Preserve inline code spans of any backtick length verbatim.
    if (currentChar === "`") {
      const backtickRunEnd = countMatchingRunEnd(rawMarkdownText, cursorOffset, "`");
      const openingBacktickCount = backtickRunEnd - cursorOffset;
      const closingBacktickEnd = findClosingBacktickRun(
        rawMarkdownText,
        backtickRunEnd,
        openingBacktickCount,
      );

      if (closingBacktickEnd !== -1) {
        outputChunks.push(rawMarkdownText.slice(cursorOffset, closingBacktickEnd));
        cursorOffset = closingBacktickEnd;
        continue;
      }

      // While streaming, hold an unclosed inline backtick in the active
      // paragraph verbatim until the closing backtick arrives.
      if (streamPhase === "streaming" && !rawMarkdownText.includes("\n\n", backtickRunEnd)) {
        outputChunks.push(rawMarkdownText.slice(cursorOffset));
        cursorOffset = rawMarkdownText.length;
        continue;
      }

      outputChunks.push(rawMarkdownText.slice(cursorOffset, backtickRunEnd));
      cursorOffset = backtickRunEnd;
      continue;
    }

    if (currentChar === "\\") {
      const nextChar = rawMarkdownText[cursorOffset + 1];

      // Preserve escaped dollar signs and backslashes so `\$` never opens math.
      if (nextChar === "$" || nextChar === "\\") {
        outputChunks.push(rawMarkdownText.slice(cursorOffset, cursorOffset + 2));
        cursorOffset += 2;
        continue;
      }

      if (nextChar === "(" || nextChar === "[") {
        const closingDelimiter = nextChar === "(" ? "\\)" : "\\]";
        const allowParagraphBreak = nextChar === "[";
        const closingOffset = findClosingBackslashDelimiter(
          rawMarkdownText,
          cursorOffset + 2,
          closingDelimiter,
          allowParagraphBreak,
        );

        if (closingOffset !== -1) {
          const mathExpressionBody = rawMarkdownText.slice(cursorOffset + 2, closingOffset);
          const renderedMath = renderLatexExpression(mathExpressionBody);
          if (renderedMath.didTransform) {
            outputChunks.push(renderedMath.renderedText);
            hasTransformedSegment = true;
            cursorOffset = closingOffset + 2;
            continue;
          }
        }
      }

      outputChunks.push("\\");
      cursorOffset += 1;
      continue;
    }

    if (currentChar === "$") {
      const dollarRunEnd = countMatchingRunEnd(rawMarkdownText, cursorOffset, "$");
      const dollarRunLength = dollarRunEnd - cursorOffset;

      // Display math `$$...$$` can span multiple lines.
      if (dollarRunLength === 2) {
        const closingDoubleDollarOffset = findClosingDoubleDollar(rawMarkdownText, dollarRunEnd);
        if (closingDoubleDollarOffset !== -1) {
          const displayMathBody = rawMarkdownText.slice(dollarRunEnd, closingDoubleDollarOffset);
          const renderedMath = renderLatexExpression(displayMathBody);
          if (renderedMath.didTransform) {
            outputChunks.push(renderedMath.renderedText);
            hasTransformedSegment = true;
            cursorOffset = closingDoubleDollarOffset + 2;
            continue;
          }
        }
        outputChunks.push("$$");
        cursorOffset = dollarRunEnd;
        continue;
      }

      // Single-dollar inline math `$...$` stays on one line and only replaces
      // when boundary checks and LaTeX rendering confirm real math content.
      if (dollarRunLength === 1) {
        const inlineMatch = matchInlineDollarMath(rawMarkdownText, cursorOffset);
        if (inlineMatch) {
          outputChunks.push(inlineMatch.renderedText);
          hasTransformedSegment = true;
          cursorOffset = inlineMatch.nextCursorOffset;
          continue;
        }
      }

      // Advance past only the opening dollar run when no valid math matched so
      // a later `$` on the same line (e.g. `$5 $\rightarrow$ $10`) can still open math.
      outputChunks.push(rawMarkdownText.slice(cursorOffset, dollarRunEnd));
      cursorOffset = dollarRunEnd;
      continue;
    }

    outputChunks.push(currentChar);
    cursorOffset += 1;
  }

  return {
    text: hasTransformedSegment ? outputChunks.join("") : rawMarkdownText,
    changed: hasTransformedSegment,
  };
}

function matchInlineDollarMath(
  rawMarkdownText: string,
  openingDollarOffset: number,
): { readonly renderedText: string; readonly nextCursorOffset: number } | null {
  const firstInnerChar = rawMarkdownText[openingDollarOffset + 1];
  if (firstInnerChar === undefined || firstInnerChar === "\n" || firstInnerChar === "\r") {
    return null;
  }

  const closingDollarOffset = findInlineClosingDollar(rawMarkdownText, openingDollarOffset + 1);
  if (closingDollarOffset === -1) {
    return null;
  }

  const inlineMathBody = rawMarkdownText.slice(openingDollarOffset + 1, closingDollarOffset);
  if (!inlineMathBody.trim()) {
    return null;
  }

  const charBeforeOpening = rawMarkdownText[openingDollarOffset - 1];
  const charAfterClosing = rawMarkdownText[closingDollarOffset + 1];
  const startsWithWhitespace = INLINE_WHITESPACE_PATTERN.test(inlineMathBody[0]);
  const endsWithWhitespace = INLINE_WHITESPACE_PATTERN.test(
    inlineMathBody[inlineMathBody.length - 1],
  );
  const containsBackslashCommand = inlineMathBody.includes("\\");

  // Expressions without an explicit LaTeX backslash command (such as `$O(n^2)$`)
  // follow strict Pandoc boundary rules to avoid false positives on prices
  // (`$5 (2^3) and $10`) or shell variables (`$HOME/$USER`).
  if (!containsBackslashCommand) {
    if (startsWithWhitespace || endsWithWhitespace) {
      return null;
    }
    if (charBeforeOpening !== undefined && ASCII_DIGIT_PATTERN.test(charBeforeOpening)) {
      return null;
    }
    if (charAfterClosing !== undefined && ASCII_ALPHANUMERIC_PATTERN.test(charAfterClosing)) {
      return null;
    }
  } else if (
    endsWithWhitespace &&
    charAfterClosing !== undefined &&
    ASCII_ALPHANUMERIC_PATTERN.test(charAfterClosing)
  ) {
    return null;
  }

  const renderedMath = renderLatexExpression(inlineMathBody);
  if (!renderedMath.didTransform) {
    return null;
  }

  return {
    renderedText: renderedMath.renderedText,
    nextCursorOffset: closingDollarOffset + 1,
  };
}

function findInlineClosingDollar(rawMarkdownText: string, searchStartOffset: number): number {
  for (let scanOffset = searchStartOffset; scanOffset < rawMarkdownText.length; scanOffset += 1) {
    const scannedChar = rawMarkdownText[scanOffset];
    if (scannedChar === "\n" || scannedChar === "\r") {
      return -1;
    }
    if (scannedChar === "\\") {
      // Skip escaped characters (especially `\$`) inside the inline expression.
      scanOffset += 1;
      continue;
    }
    if (scannedChar === "`") {
      // Inline code backticks cannot be crossed by a single-dollar span.
      return -1;
    }
    if (scannedChar === "$") {
      // Skip double dollars rather than splitting `$$` in half.
      if (rawMarkdownText[scanOffset + 1] === "$") {
        return -1;
      }
      return scanOffset;
    }
  }
  return -1;
}

function findClosingDoubleDollar(rawMarkdownText: string, searchStartOffset: number): number {
  for (let scanOffset = searchStartOffset; scanOffset < rawMarkdownText.length - 1; scanOffset += 1) {
    // Never let an unclosed `$$` (such as a shell PID reference) swallow a
    // following fenced code block.
    if (
      (scanOffset === 0 || rawMarkdownText[scanOffset - 1] === "\n") &&
      matchFenceOpening(rawMarkdownText, scanOffset)
    ) {
      return -1;
    }
    const scannedChar = rawMarkdownText[scanOffset];
    if (scannedChar === "\\") {
      scanOffset += 1;
      continue;
    }
    if (scannedChar === "$") {
      if (rawMarkdownText[scanOffset + 1] === "$") {
        // Ensure we match an exact `$$` pair rather than the start of `$$$`.
        if (rawMarkdownText[scanOffset + 2] !== "$") {
          return scanOffset;
        }
        scanOffset = countMatchingRunEnd(rawMarkdownText, scanOffset, "$") - 1;
        continue;
      }
      // TeX forbids unescaped single `$` inside `$$...$$`, so aborting here
      // prevents two stray `$$` tokens from swallowing inline `$...$` between them.
      return -1;
    }
  }
  return -1;
}

function findClosingBackslashDelimiter(
  rawMarkdownText: string,
  searchStartOffset: number,
  closingDelimiter: "\\)" | "\\]",
  allowParagraphBreak: boolean,
): number {
  for (let scanOffset = searchStartOffset; scanOffset < rawMarkdownText.length - 1; scanOffset += 1) {
    if (
      (scanOffset === 0 || rawMarkdownText[scanOffset - 1] === "\n") &&
      matchFenceOpening(rawMarkdownText, scanOffset)
    ) {
      return -1;
    }
    if (
      !allowParagraphBreak &&
      rawMarkdownText[scanOffset] === "\n" &&
      rawMarkdownText[scanOffset + 1] === "\n"
    ) {
      return -1;
    }
    if (
      rawMarkdownText[scanOffset] === "\\" &&
      rawMarkdownText[scanOffset + 1] === closingDelimiter[1]
    ) {
      return scanOffset;
    }
    if (rawMarkdownText[scanOffset] === "\\") {
      scanOffset += 1;
    }
  }
  return -1;
}

function matchFenceOpening(rawMarkdownText: string, lineStartOffset: number): FenceOpening | null {
  let scanOffset = lineStartOffset;
  while (
    scanOffset < rawMarkdownText.length &&
    (rawMarkdownText[scanOffset] === " " || rawMarkdownText[scanOffset] === "\t")
  ) {
    scanOffset += 1;
  }

  const candidateFenceChar = rawMarkdownText[scanOffset];
  if (candidateFenceChar !== "`" && candidateFenceChar !== "~") {
    return null;
  }

  const fenceRunEnd = countMatchingRunEnd(rawMarkdownText, scanOffset, candidateFenceChar);
  const fenceLength = fenceRunEnd - scanOffset;
  if (fenceLength < 3) {
    return null;
  }

  const lineBreakOffset = rawMarkdownText.indexOf("\n", fenceRunEnd);
  const openingLineEnd = lineBreakOffset === -1 ? rawMarkdownText.length : lineBreakOffset;
  const infoString = rawMarkdownText.slice(fenceRunEnd, openingLineEnd);

  // CommonMark forbids backticks in a backtick fence's info string so single-line
  // triple-backtick code spans (```` ```code``` ````) are parsed as inline code.
  if (candidateFenceChar === "`" && infoString.includes("`")) {
    return null;
  }

  return {
    fenceChar: candidateFenceChar,
    fenceLength,
    nextLineOffset: lineBreakOffset === -1 ? rawMarkdownText.length : lineBreakOffset + 1,
  };
}

function findFenceClosingEnd(rawMarkdownText: string, fenceOpening: FenceOpening): number {
  let lineStartOffset = fenceOpening.nextLineOffset;

  while (lineStartOffset < rawMarkdownText.length) {
    const lineBreakOffset = rawMarkdownText.indexOf("\n", lineStartOffset);
    const lineEndOffset = lineBreakOffset === -1 ? rawMarkdownText.length : lineBreakOffset;
    const nextLineStartOffset = lineBreakOffset === -1 ? rawMarkdownText.length : lineBreakOffset + 1;

    let scanOffset = lineStartOffset;
    while (
      scanOffset < lineEndOffset &&
      (rawMarkdownText[scanOffset] === " " || rawMarkdownText[scanOffset] === "\t")
    ) {
      scanOffset += 1;
    }

    if (rawMarkdownText[scanOffset] === fenceOpening.fenceChar) {
      const closingRunEnd = countMatchingRunEnd(
        rawMarkdownText,
        scanOffset,
        fenceOpening.fenceChar,
      );
      const closingFenceLength = closingRunEnd - scanOffset;
      const trailingContent = rawMarkdownText.slice(closingRunEnd, lineEndOffset).trim();

      if (closingFenceLength >= fenceOpening.fenceLength && trailingContent.length === 0) {
        return nextLineStartOffset;
      }
    }

    lineStartOffset = nextLineStartOffset;
  }

  return rawMarkdownText.length;
}

function findClosingBacktickRun(
  rawMarkdownText: string,
  searchStartOffset: number,
  expectedBacktickCount: number,
): number {
  let scanOffset = searchStartOffset;
  while (scanOffset < rawMarkdownText.length) {
    const nextBacktickOffset = rawMarkdownText.indexOf("`", scanOffset);
    if (nextBacktickOffset === -1) {
      return -1;
    }
    const runEndOffset = countMatchingRunEnd(rawMarkdownText, nextBacktickOffset, "`");
    if (runEndOffset - nextBacktickOffset === expectedBacktickCount) {
      return runEndOffset;
    }
    scanOffset = runEndOffset;
  }
  return -1;
}

function countMatchingRunEnd(sourceText: string, startOffset: number, targetChar: string): number {
  let scanOffset = startOffset;
  while (scanOffset < sourceText.length && sourceText[scanOffset] === targetChar) {
    scanOffset += 1;
  }
  return scanOffset;
}
