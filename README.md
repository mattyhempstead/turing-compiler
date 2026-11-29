# Turing Studio

[Open the live compiler playground](https://mattyhempstead.github.io/turing-compiler/)

A static browser playground for compiling a subset of Python into a deterministic, single-tape Turing machine. Edit a program or select an example, set the integer input, and choose **Compile**. **Step** advances one transition. **Run** and **Pause** control playback. Changing the input resets the tape and reuses the compiled machine.

**2 symbols** is the default tape alphabet. Every cell stores either `0` (also the blank) or `1`. A bracket groups consecutive bits that together encode one compiler symbol. Hover a bit to see its address, position in the block, and the block’s meaning. **Multi-symbol** recompiles the same source using a distinct tape symbol for every compiler symbol and resets the tape to the selected input.

For **Sum to n**, calling `main(2)` writes `0001 0101 0101 0010` starting at `@0`. Spaces separate four-bit blocks for readability. The corresponding multi-symbol tape is `[1] [5] [5] [2]`. The ends mark the boundaries and each middle unit contributes one to `n`. **Input at start** keeps that encoding visible as the tape changes. **Output at halt** subtracts the number of negative return units from the number of positive ones. **Symbol key** shows the live physical symbol counts and the program’s binary block encodings.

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

The compiler lowers control flow to jumps and integer operations on signed unary units. For a multi-symbol alphabet of size `k`, the binary compiler encodes each symbol in `ceil(log2(k))` bits, most significant first. It generates finite states to read the bits, rewrite the block when needed, and align the head with the destination block. **Step**, the diagram, the trace, and the exported transition table use the selected machine’s physical transitions. The input determines only the starting tape. The interactive runner accepts inputs from −100,000 to 100,000. Short inputs work best for visualization.

## Verify

`npm test` exercises the compiler, runs the generated machines against Python 3, and checks the exported transition format independently. Python 3 is used by the test suite. Visitors only need a browser.
