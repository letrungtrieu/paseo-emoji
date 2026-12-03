Paseo Emoji renders LaTeX special symbols and inline math expressions in assistant messages as readable Unicode characters inside Paseo.

Assistant providers such as Antigravity frequently emit inline LaTeX symbols like `$\rightarrow$` and `$\leftarrow$` in Markdown replies. Paseo Emoji transforms matching assistant timeline entries on the client while preserving fenced code blocks, inline code spans, prices, and shell variables, then renders the result with Paseo's built-in Markdown view.

## Requirements

Requires Paseo 0.17.4 or later. Runs entirely on the client across desktop, web, iOS, and Android with no daemon subprocess or external network requests.

## Capabilities and limits

- Converts inline `$...$`, display `$$...$$`, `\(...\)`, and `\[...\]` LaTeX expressions containing recognized symbols, arrows, comparison and math operators, Greek letters, set and logic notation, blackboard bold letters, superscripts, subscripts, `\frac`, and `\sqrt`.
- Leaves assistant messages untouched when no supported LaTeX expression is present.
- Skips fenced code blocks, inline code spans, escaped dollar signs, and complex LaTeX environments such as `\begin{...}` blocks.
- Reads only timeline message text in memory on the client and sends no data off the device.
