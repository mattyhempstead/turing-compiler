# Turing Studio

[Open the live compiler playground](https://mattyhempstead.github.io/turing-compiler/)

A static browser playground for compiling a subset of Python into a deterministic, single-tape Turing machine. Edit a program or select an example, set the integer input, and choose **Compile**. **Step** advances one transition. **Run** and **Pause** control playback. Changing the input resets the tape and reuses the compiled machine.

Each tape cell shows its address (`@0`, `@1`, …) above it, its stored symbol code in large type, and the compiler’s meaning below. Open **Symbol key** to see the whole alphabet for the compiled program. Each row shows how many cells on the entire tape currently hold that code and the symbol name used in **Export JSON**.

For **Sum to n**, calling `main(2)` writes `[1] [5] [5] [2]` starting at address `@0`. Codes `1` and `2` mark the boundaries. Each `5` contributes one unit to `n`. Other cells start blank, with code `0`. **Input at start** keeps the original encoding visible while the tape changes. **Output at halt** counts cells with the positive and negative `[return]` codes across the entire tape. Their difference is the returned integer.

**Next transition** shows the rule a single **Step** will execute, using the same read and write codes as the tape and diagram. Use the tape's **−**, **+**, or zoom slider to see between 5 and 2,049 cells centered on the head. Hover or tap a cell to decode it, including at the widest zoom. With the tape focused, the arrow keys inspect adjacent cells and **Home** selects the head. **Auto** fits the cell size to your screen.

The machine inspector shows the total states, transitions, and tape symbols, plus the start and halt states. **Transitions** opens the full rule table. Browse its pages or select a state to see its rules. The state diagram follows the head, **Trace** shows recent moves, and **Export JSON** includes the complete machine and its input and output encoding.

## Run locally

Use Node.js 24 or newer.

```sh
npm ci
npm run dev
```

## Build and host

```sh
npm run build
npm run preview
```

The production site is the contents of `dist/`. Serve this directory over HTTP or HTTPS so the browser can load the compiler worker. Scripts, fonts, styles, and the worker use relative asset URLs, including when the site is served under a repository subpath.

For GitHub Pages, enable **Settings → Pages → Build and deployment → Source → GitHub Actions** in your repository. The included workflow tests, builds, and deploys on pushes to the default branch. It can also be run from the Actions tab.

## Language

Write `def main(n):` with one integer parameter and a final integer `return`. The parameter can have another name. The compiler supports signed decimal integers, local variables, addition and subtraction, compound assignments, comparisons, integer truth tests, nested branches and loops, and `for i in range(stop)`. The in-app language guide describes the subset. Diagnostics identify the source line.

The compiler lowers control flow to conditional and unconditional jumps. Integer operations expand to ordinary transitions that read and write tagged unary units on the tape. The program determines the states and alphabet. The input determines only the starting tape. The interactive runner accepts inputs from −100,000 to 100,000. Short inputs work best for visualization.

## Verify

`npm test` exercises the compiler, runs the generated machines against Python 3, and checks the exported transition format independently. Python 3 is used by the test suite. Visitors only need a browser.
