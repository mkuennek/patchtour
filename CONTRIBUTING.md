# Contributing to patchtour

## Run the project

Use a source checkout with Node.js 20 or later, npm, Git, `tar`, and a POSIX shell. The CLI and browser application use built-in Node and browser APIs. You can run them directly after cloning.

```sh
node bin/patchtour.js --help
npm test
```

The tests use Node's test runner. They create temporary Git repositories and start review servers on loopback. To work on one area, run its test file directly, for example `node --test test/loop.test.js` for the capture, comment, reply and finish workflow.

To exercise the review page with your changes, export the [Click review fixture](https://github.com/mkuennek/patchtour/tree/main/eval/blind-study/01) and open the HTML file named in the output.

```sh
node bin/patchtour.js export eval/blind-study/01 -o "$(mktemp -d)/review.html"
```

For changes to first-screen layout, the separate browser density check counts visible words and controls in a desktop viewport. With `agent-browser` and its browser installed, run `node test/density.mjs`. You can also pass a review session directory to check a particular change.

To check the layout CPU budgets on a consistent machine, run `PATCHTOUR_LAYOUT_BENCHMARK=1 node --test test/layout.test.js`. The standard suite checks lazy geometry computation and cache reuse on every runner.

## Where to make a change

| Directory | Responsibility |
| --- | --- |
| [bin](bin/) | CLI commands and arguments. |
| [src](src/) | Capture Git changes, validate maps, store evidence and review feedback, serve and export the page. |
| [app](app/) | Browser UI in JavaScript and CSS. The server and exporter embed these assets in the review page. |
| [skills/patchtour](skills/patchtour/) | Instructions for the agent that writes the map and responds to feedback. |
| [docs](docs/) | Format reference, review walkthrough and example maps. The CLI prints the format reference with `patchtour guide`. |
| [test](https://github.com/mkuennek/patchtour/tree/main/test) | Unit and integration tests. |
| [eval](https://github.com/mkuennek/patchtour/tree/main/eval) | Review fixtures, reader-study protocols and results. |

## Reporting a problem or proposing a change

For a bug report, include the patchtour version (`patchtour --version`), Node version, operating system, and the smallest change that reproduces the problem. Include the command or review-page action, what you expected, and what happened. If you share a session, diff, or screenshot, use an example you can make public.

In a pull request, describe the behavior a reviewer can observe and how you checked it. Include a focused regression test for a bug fix when possible. For changes to the map format or agent workflow, check the CLI help, [map guide](docs/guide.md) and [skill instructions](skills/patchtour/SKILL.md) together.
