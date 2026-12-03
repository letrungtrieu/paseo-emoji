// Secondary LaTeX lookup tables for structural constructs: escaped math
// punctuation, `\not` negations, blackboard-bold sets, vulgar fractions,
// superscripts/subscripts, and wrapper command classification.

// Single-character escaped commands permitted inside math mode (e.g. `\{`, `\%`).
export const ESCAPED_MATH_PUNCTUATION: Readonly<Record<string, string>> = {
  "{": "{",
  "}": "}",
  "%": "%",
  "&": "&",
  "#": "#",
  $: "$",
  _: "_",
  ",": " ",
  ";": " ",
  ":": " ",
  " ": " ",
  "!": "",
  "|": "‖",
};

// Negated relation pairs resolved when `\not` directly precedes an ASCII
// comparison operator or TeX relation command.
export const NEGATED_RELATION_MAP: Readonly<Record<string, string>> = {
  "=": "≠",
  "<": "≮",
  ">": "≯",
  in: "∉",
  subset: "⊄",
  supset: "⊅",
  subseteq: "⊈",
  supseteq: "⊉",
  equiv: "≢",
  approx: "≉",
  sim: "≁",
  simeq: "≄",
  cong: "≇",
  parallel: "∦",
  mid: "∤",
  le: "≰",
  leq: "≰",
  ge: "≱",
  geq: "≱",
};

// Standard blackboard-bold letters used in `\mathbb{R}`, `\mathbb{N}`, etc.
export const BLACKBOARD_BOLD_MAP: Readonly<Record<string, string>> = {
  C: "ℂ",
  E: "𝔼",
  F: "𝔽",
  H: "ℍ",
  N: "ℕ",
  P: "ℙ",
  Q: "ℚ",
  R: "ℝ",
  Z: "ℤ",
};

// Precomposed Unicode vulgar fractions keep simple ratios compact inline.
export const COMMON_FRACTION_MAP: Readonly<Record<string, string>> = {
  "1/2": "½",
  "1/3": "⅓",
  "2/3": "⅔",
  "1/4": "¼",
  "3/4": "¾",
  "1/5": "⅕",
  "2/5": "⅖",
  "3/5": "⅗",
  "4/5": "⅘",
  "1/6": "⅙",
  "5/6": "⅚",
  "1/7": "⅐",
  "1/8": "⅛",
  "3/8": "⅜",
  "5/8": "⅝",
  "7/8": "⅞",
  "1/9": "⅑",
  "1/10": "⅒",
};

// Unicode superscript characters for exponents such as `$O(n^2)$` and `$2^{10}$`.
export const SUPERSCRIPT_CHAR_MAP: Readonly<Record<string, string>> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "=": "⁼",
  "(": "⁽",
  ")": "⁾",
  a: "ᵃ",
  b: "ᵇ",
  c: "ᶜ",
  d: "ᵈ",
  e: "ᵉ",
  f: "ᶠ",
  g: "ᵍ",
  h: "ʰ",
  i: "ⁱ",
  j: "ʲ",
  k: "ᵏ",
  l: "ˡ",
  m: "ᵐ",
  n: "ⁿ",
  o: "ᵒ",
  p: "ᵖ",
  r: "ʳ",
  s: "ˢ",
  t: "ᵗ",
  u: "ᵘ",
  v: "ᵛ",
  w: "ʷ",
  x: "ˣ",
  y: "ʸ",
  z: "ᶻ",
  T: "ᵀ",
};

// Unicode subscript characters for indices such as `$x_0$`, `$x_i$`, and `$a_{n+1}$`.
export const SUBSCRIPT_CHAR_MAP: Readonly<Record<string, string>> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "-": "₋",
  "=": "₌",
  "(": "₍",
  ")": "₎",
  a: "ₐ",
  e: "ₑ",
  h: "ₕ",
  i: "ᵢ",
  j: "ⱼ",
  k: "ₖ",
  l: "ₗ",
  m: "ₘ",
  n: "ₙ",
  o: "ₒ",
  p: "ₚ",
  r: "ᵣ",
  s: "ₛ",
  t: "ₜ",
  u: "ᵤ",
  v: "ᵥ",
  x: "ₓ",
};

// Delimiter-sizing directives control visual bracket height only in TeX and
// carry no semantic glyph of their own in plain Unicode output.
export const DELIMITER_SIZING_COMMANDS = new Set([
  "left",
  "right",
  "big",
  "Big",
  "bigg",
  "Bigg",
  "bigl",
  "bigr",
  "Bigl",
  "Bigr",
  "biggl",
  "biggr",
  "Biggl",
  "Biggr",
  "displaystyle",
  "textstyle",
  "scriptstyle",
]);

// Plain-text wrapper commands keep inner prose literal instead of parsing it
// as mathematical variables.
export const LITERAL_TEXT_WRAPPER_COMMANDS = new Set([
  "text",
  "textrm",
  "textit",
  "textbf",
  "mbox",
  "operatorname",
]);

// Math font wrappers still allow nested TeX commands (such as `\mathbf{\Delta}`),
// so the expression parser recursively evaluates their braced body.
export const MATH_FONT_WRAPPER_COMMANDS = new Set([
  "mathrm",
  "mathbf",
  "mathit",
  "mathsf",
  "mathtt",
  "mathcal",
  "boldsymbol",
]);
