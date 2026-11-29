# Turing Studio

[Open the live compiler playground](https://mattyhempstead.github.io/turing-compiler/)

A static browser playground for compiling a subset of Python into a deterministic, single-tape Turing machine. Edit a program or select an example, set the integer input, and choose **Compile**. **Step** advances one transition. **Run** and **Pause** control playback. Changing the input resets the tape and reuses the compiled machine.

The state diagram follows the head. Select a state to inspect its rules, open **Trace** for recent moves, or choose **Export JSON** for the full transition table, alphabet, start and halt states, and input and output encoding.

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
