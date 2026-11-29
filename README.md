# Turing Studio

[Open the live compiler playground](https://mattyhempstead.github.io/turing-compiler/)

A static browser playground for compiling a subset of Python into a deterministic, single-tape Turing machine. Edit a program or select an example, set the integer input, and choose **Compile**. **Step** advances one transition. **Run** and **Pause** control playback. Changing the input resets the tape and reuses the compiled machine.

**2 symbols** is the default tape alphabet. Every cell stores either `0` (also the blank) or `1`. **Multi-symbol** gives the compiler a larger alphabet for its workspace. Both modes read and return integers in the same signed-unary format, directly on the tape.

For **Sum to n**, `main(2)` starts with `0 0 11 0…` and halts with `0 0 111 0…`, which reads as 3. Spaces show the fields. The head starts and halts on the sign at `@0`. A sign of `1` means negative. Address `@1` is a zero divider. From `@2`, count consecutive ones until the first zero. Thus `1 0 111 0…` means −3 and an all-zero field means 0. All other cells start blank.

The browser writes the argument on the tape before the first step. The machine works with those cells and uses them to return its answer. Once it stops, the browser reads the output from the same addresses. The live strip follows the number through those stages. During a copy, a temporary gap in the ones marks the machine’s progress. **Input at start** keeps the original argument visible, and **Output when finished** shows the final cells and result. The machine keeps its working storage at negative addresses.

**Next transition** shows the rule a single **Step** will execute. Drag or swipe the tape, scroll horizontally, or use the pan arrows to explore any region while the head moves. **Show input/output** keeps the view at the cells starting at `@0`, including as you zoom. **Follow head** centers it on the head again. With the tape focused, the arrow keys inspect adjacent cells, **Shift + left/right** pans, and **Home** resumes following. Zoom from 5 to 2,049 cells or use **Auto** to fit your screen. Hover or tap any cell for its meaning.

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

The compiler lowers control flow to jumps and integer operations on signed unary units. The parameter stays in the public field, which the machine reuses for its return value. For a workspace alphabet of size `k`, the binary compiler encodes each workspace symbol in `ceil(log2(k))` bits, most significant first. The symbol key lists each block. The generated rules set up the workspace, update the sign and the row of ones, and bring the head back to the sign cell. The simulator, state diagram, trace, and JSON export all use those same physical transitions. The interactive runner accepts inputs from −100,000 to 100,000. Short inputs work best for visualization.

## Verify

`npm test` exercises the compiler, runs the generated machines against Python 3, and checks the exported transition format independently. Python 3 is used by the test suite. Visitors only need a browser.
