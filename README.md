# patchtour

Patchtour turns a Git diff into a local review organized by the goals of the change. Your coding agent explains what each goal does, links its claims to changed lines, and attaches evidence from running the old and new code. In the browser, you can read the explanation, inspect the diff, and ask the agent for a fix at the line that needs it.

![Patchtour’s summary of the Click review shows how deprecated commands displayed help text before and after the change](docs/shots/click-review.png)

## Install the CLI

With Node.js 20 or newer, install Patchtour from npm:

```sh
npm install --global patchtour
patchtour --version
```

For the `/patchtour` agent command, see [Review your own changes](#review-your-own-changes).

## Try a review

With Git and Node.js 20 or newer, you can explore a completed review from a source checkout. This example follows a change to how the Click command-line library displays help for deprecated commands.

```sh
git clone https://github.com/mkuennek/patchtour.git
cd patchtour
node bin/patchtour.js export eval/blind-study/01 -o "$(mktemp -d)/review.html"
```

Open the printed HTML file in a browser and select **Start the review**. Read the goal, compare the recorded output, then select **Inspect the code** to see the implementation. The example runs offline and needs no agent or package installation.

## Review your own changes

The CLI runs directly from the checkout. For the full workflow, you need Git, Node.js 20+, and a coding agent that can load the bundled skill and run shell commands. Capturing command output and running live comparisons also use `tar` and a POSIX shell.

From the patchtour checkout, run the following commands with [mise](https://mise.jdx.dev/).

```sh
mise trust       # after reviewing mise.toml
mise install
mise run deploy
```

The task links `~/.local/bin/patchtour` to this checkout and installs the skill under `~/.agents/skills/patchtour`. Keep the checkout in place, put `~/.local/bin` on your `PATH`, and make sure `node --version` reports 20 or newer in the repository you want to review. Start a fresh agent session there. If your agent uses a different skill directory, point it at the [bundled skill](skills/patchtour/SKILL.md).

1. Ask your agent to run `/patchtour`. You can supply a base branch, for example `/patchtour develop`. By default the capture includes local edits and untracked files that Git does not ignore.
2. The agent writes a map, and the CLI checks that it accounts for the changed lines. When available, a second agent checks individual claims against the linked code and evidence.
3. In the local review, **Summary** introduces the goals, **Architecture** shows which components and files they touch, and **Review** walks through each goal with its findings and evidence.
4. Send comments from the review page. Your agent receives them through the CLI, can reply inline, and can update the same review after making fixes.

Sessions live under `.patchtour/` in the reviewed repository. A session or exported HTML file can contain source code, command output, screenshots and review comments. Inspect what it contains before sharing it. Run captures and live comparisons only for code and commands you trust. They execute with your local account's permissions.

## Working with the CLI

| Task | Command |
| --- | --- |
| Capture committed changes from a base to a head | `patchtour new --base main --head HEAD` |
| Read the format for the session's `map.json` | `patchtour guide` |
| Validate an authored map against the captured diff | `patchtour check <session>` |
| Open a review and listen for feedback | `patchtour open <session>` |
| Refresh an existing review after fixes | `patchtour update <session>` |
| Write a self-contained HTML review | `patchtour export <session> -o review.html` |

`new` prints the session directory and the paths the agent needs to read and write. Substitute that directory for `<session>`. Run `patchtour --help` for all commands and flags.

## Documentation

- [Review walkthrough and keyboard shortcuts](docs/reviewing.md)
- [Map format and evidence guide](docs/guide.md) and [example map](docs/example-map.json)
- [Contributing and running the tests](CONTRIBUTING.md)
- [Design studies and evaluation results](https://github.com/mkuennek/patchtour/blob/main/eval/design-history.md)

## License

Patchtour is released under the [MIT License](LICENSE). Third-party examples in the [blind study](https://github.com/mkuennek/patchtour/blob/main/eval/blind-study/README.md) include their own source and license information.
