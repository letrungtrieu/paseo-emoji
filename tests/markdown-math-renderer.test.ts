import { describe, expect, it } from "vitest";
import { renderLatexExpression } from "../client/parser/latex-expression";
import { renderMarkdownSpecialCharacters } from "../client/parser/markdown-math-renderer";
import {
  SPECIAL_CHARACTERS_TIMELINE_KIND,
  SPECIAL_CHARACTERS_TIMELINE_VERSION,
  specialCharactersMessageSchema,
  transformAssistantMessage,
} from "../client/timeline/special-text-renderer";

describe("renderMarkdownSpecialCharacters", () => {
  // Verifies the exact arrow expressions reported from Antigravity replies in Paseo.
  it("renders inline right and left arrows in prose and tables", () => {
    const proseOutcome = renderMarkdownSpecialCharacters(
      "Client $\\rightarrow$ Daemon $\\leftarrow$ Worker",
    );
    expect(proseOutcome).toEqual({
      text: "Client → Daemon ← Worker",
      changed: true,
    });

    const compactArrowOutcome = renderMarkdownSpecialCharacters("Input$\\rightarrow$Output");
    expect(compactArrowOutcome).toEqual({
      text: "Input→Output",
      changed: true,
    });

    const spacedArrowOutcome = renderMarkdownSpecialCharacters("Step 1 $ \\rightarrow $ Step 2");
    expect(spacedArrowOutcome).toEqual({
      text: "Step 1 → Step 2",
      changed: true,
    });

    const tableOutcome = renderMarkdownSpecialCharacters(
      "| Flow | Direction |\n| --- | --- |\n| Request | A $\\rightarrow$ B |\n| Response | A $\\leftarrow$ B |",
    );
    expect(tableOutcome.changed).toBe(true);
    expect(tableOutcome.text).toContain("| Request | A → B |");
    expect(tableOutcome.text).toContain("| Response | A ← B |");
  });

  // Confirms broader symbol coverage beyond basic arrows so common math and
  // logic annotations from LLMs render cleanly in the same pipeline.
  it("renders arrows, relations, operators, Greek letters, sets, and blackboard bold", () => {
    const symbolOutcome = renderMarkdownSpecialCharacters(
      "If $\\alpha \\le \\beta$ and $x \\in \\mathbb{R}$, then $A \\Rightarrow B \\iff C \\neq \\emptyset$ ($\\pm 5 \\times 10$).",
    );
    expect(symbolOutcome).toEqual({
      text: "If α ≤ β and x ∈ ℝ, then A ⇒ B ⇔ C ≠ ∅ (± 5 × 10).",
      changed: true,
    });

    const negatedOutcome = renderMarkdownSpecialCharacters(
      "Check $a \\not= b$ and $x \\not\\in S$.",
    );
    expect(negatedOutcome).toEqual({
      text: "Check a ≠ b and x ∉ S.",
      changed: true,
    });
  });

  // Covers structured TeX constructs such as fractions, radicals, scripts, and
  // text/font wrappers frequently emitted in algorithm explanations.
  it("renders superscripts, subscripts, fractions, roots, and wrappers", () => {
    const complexityOutcome = renderMarkdownSpecialCharacters(
      "Runs in $O(n \\log n)$ and $O(n^2)$ with $2^{10}$ states, $x_{i+1} = \\frac{1}{2} + \\sqrt{a + b}$, $\\sqrt[3]{8}$, $90^\\circ$, and $\\text{step\\_1} \\to \\mathbf{\\Delta}$.",
    );
    expect(complexityOutcome).toEqual({
      text: "Runs in O(n log n) and O(n²) with 2¹⁰ states, xᵢ₊₁ = ½ + √(a + b), ∛8, 90°, and step\\_1 → Δ.",
      changed: true,
    });

    const compoundFraction = renderLatexExpression("\\frac{a + b}{c} + \\left(x_0\\right)");
    expect(compoundFraction).toEqual({
      renderedText: "(a + b)/c + (x₀)",
      didTransform: true,
    });
  });

  // Ensures alternate LaTeX delimiters (`$$...$$`, `\(...\)`, `\[...\]`) are
  // handled alongside single-dollar inline math.
  it("renders display math and backslash math delimiters", () => {
    const inlineParenOutcome = renderMarkdownSpecialCharacters(
      "Inline \\(\\rightarrow\\) and \\(\\leftarrow\\).",
    );
    expect(inlineParenOutcome).toEqual({
      text: "Inline → and ←.",
      changed: true,
    });

    const displayDollarOutcome = renderMarkdownSpecialCharacters(
      "Diagram:\n$$\nA \\longrightarrow B\n$$",
    );
    expect(displayDollarOutcome).toEqual({
      text: "Diagram:\nA ⟶ B",
      changed: true,
    });

    const displayBracketOutcome = renderMarkdownSpecialCharacters(
      "Equation: \\[x \\ge 0 \\implies y \\le 1\\]",
    );
    expect(displayBracketOutcome).toEqual({
      text: "Equation: x ≥ 0 ⇒ y ≤ 1",
      changed: true,
    });
  });

  // Code examples and documentation must remain untouched so the plugin never
  // mutates code snippets that intentionally contain LaTeX or shell `$`.
  it("preserves fenced code blocks and inline code spans verbatim", () => {
    const markdownWithCode = [
      "Use `$\\rightarrow$` in code or `` `$\\leftarrow$` `` in double ticks.",
      "",
      "```tex",
      "$\\rightarrow$ and $\\leftarrow$",
      "```",
      "",
      "~~~md",
      "$$A \\Rightarrow B$$",
      "~~~",
      "",
      "Outside code: $\\rightarrow$ works.",
    ].join("\n");

    const renderedOutcome = renderMarkdownSpecialCharacters(markdownWithCode);
    expect(renderedOutcome.changed).toBe(true);
    expect(renderedOutcome.text).toContain("Use `$\\rightarrow$` in code or `` `$\\leftarrow$` ``");
    expect(renderedOutcome.text).toContain("```tex\n$\\rightarrow$ and $\\leftarrow$\n```");
    expect(renderedOutcome.text).toContain("~~~md\n$$A \\Rightarrow B$$\n~~~");
    expect(renderedOutcome.text).toContain("Outside code: → works.");
  });

  // Verifies prices, shell variables, escaped dollars, snake_case identifiers,
  // and complex TeX environments are never falsely rewritten.
  it("avoids false positives on currency, shell variables, escapes, and TeX environments", () => {
    const safeInputs = [
      "It costs $5 and saves $10 every month.",
      "Estimate $5 (2^3) and $10 total.",
      "Path is $HOME/$USER and $PATH.",
      "Identifier $my_var$ stays literal.",
      "Escaped \\$\\rightarrow$ stays literal.",
      "Unknown $\\custommacro$ stays literal.",
      "$$\\begin{matrix} a & b \\\\ c & d \\end{matrix}$$",
    ];

    for (const untouchedSample of safeInputs) {
      expect(renderMarkdownSpecialCharacters(untouchedSample)).toEqual({
        text: untouchedSample,
        changed: false,
      });
    }

    // Currency on the same line must not block a real LaTeX expression after it.
    const mixedPriceAndArrow = renderMarkdownSpecialCharacters(
      "Cost is $5 $\\rightarrow$ $10 and latency $\\le 10$ms.",
    );
    expect(mixedPriceAndArrow).toEqual({
      text: "Cost is $5 → $10 and latency ≤ 10ms.",
      changed: true,
    });

    // Stray shell `$$` PIDs must not swallow code fences or inline math between them.
    const shellPidWithFence = [
      "Shell PID is $$",
      "",
      "```bash",
      "echo '$\\rightarrow$'",
      "```",
      "",
      "End $$",
    ].join("\n");
    expect(renderMarkdownSpecialCharacters(shellPidWithFence)).toEqual({
      text: shellPidWithFence,
      changed: false,
    });

    const shellPidAroundArrow = renderMarkdownSpecialCharacters(
      "PID $$ sends $\\rightarrow$ child $$",
    );
    expect(shellPidAroundArrow).toEqual({
      text: "PID $$ sends → child $$",
      changed: true,
    });
  });

  // Escapes Markdown-active punctuation inside converted math so Paseo's
  // Markdown renderer displays literal glyphs instead of italics or HTML tags.
  it("escapes Markdown-sensitive characters produced by math rendering", () => {
    const unsafeMathOutcome = renderMarkdownSpecialCharacters(
      "Bounds $|x| \\le 1$, comparison $a<b \\implies c$, and fallback $x_{foo} + y_{bar}$.",
    );
    expect(unsafeMathOutcome).toEqual({
      text: "Bounds \\|x\\| ≤ 1, comparison a\\<b ⇒ c, and fallback x\\_(foo) + y\\_(bar).",
      changed: true,
    });
  });

  // Protects live streaming output from flickering while code fences or inline
  // code spans are still incomplete.
  it("handles incomplete streaming code blocks and partial LaTeX tokens safely", () => {
    const partialArrowOutcome = renderMarkdownSpecialCharacters("Flow $\\right", {
      phase: "streaming",
    });
    expect(partialArrowOutcome).toEqual({
      text: "Flow $\\right",
      changed: false,
    });

    const unclosedFenceOutcome = renderMarkdownSpecialCharacters(
      "Example:\n```ts\nconst arrow = '$\\rightarrow$';",
      { phase: "streaming" },
    );
    expect(unclosedFenceOutcome.changed).toBe(false);

    const unclosedInlineCodeOutcome = renderMarkdownSpecialCharacters(
      "Try `$\\rightarrow$",
      { phase: "streaming" },
    );
    expect(unclosedInlineCodeOutcome.changed).toBe(false);
  });
});

describe("transformAssistantMessage", () => {
  // Ordinary messages without special tokens must return `undefined` so Paseo
  // keeps its native timeline row without unnecessary replacement overhead.
  it("returns undefined when an assistant message has no transformable math", () => {
    const untouchedResult = transformAssistantMessage({
      item: { type: "assistant_message", text: "Plain Markdown with **bold** text." },
      phase: "complete",
    });
    expect(untouchedResult).toBeUndefined();
  });

  // Replacement items must satisfy the registered Zod schema across streaming
  // and complete phases with a stable plugin-local identity.
  it("returns a schema-valid plugin item when LaTeX symbols are transformed", () => {
    const streamingResult = transformAssistantMessage({
      item: {
        type: "assistant_message",
        text: "Step A $\\rightarrow$ Step B $\\leftarrow$ Step C",
      },
      phase: "streaming",
    });

    expect(streamingResult?.items).toHaveLength(1);
    const replacementItem = streamingResult?.items[0];
    expect(replacementItem).toMatchObject({
      type: "plugin",
      id: "assistant-message",
      kind: SPECIAL_CHARACTERS_TIMELINE_KIND,
      version: SPECIAL_CHARACTERS_TIMELINE_VERSION,
    });

    const parsedPayload = specialCharactersMessageSchema.parse(replacementItem?.data);
    expect(parsedPayload).toEqual({
      text: "Step A → Step B ← Step C",
      phase: "streaming",
    });
  });
});
