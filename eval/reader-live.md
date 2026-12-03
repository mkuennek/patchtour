## What this is
A measurement of how well a code-review web page lets a newcomer understand one code change **in a short review**. You are the test reader: a senior engineer who has never seen this project or this change. Follow the protocol exactly and report honestly. A low score is as useful as a high one; do not try to work around the limits. Change nothing, critique nothing.

Your working directory is the current one. Write only there. Do not read, list or search any file outside it (no ls/find/cat/grep/git elsewhere), do not read source code, JSON, or the app's `/api/` URLs. Your only source is what you **see** in screenshots of the app. The one exception: you may read the agent-browser skill file and run `agent-browser skills get core` to learn the browser commands; that is allowed and does not break the protocol.

## The app
It runs at http://127.0.0.1:__PORT__/ . Drive it with the `agent-browser` CLI using `--session __ID__` on every command. First: `agent-browser --session __ID__ set viewport 1440 900`, then `open` the URL.

## The budget: 12 screens
You see the app only through viewport screenshots, the way a person sees one screenful at a time.
- A **screen** is one `agent-browser --session __ID__ screenshot ./screen-NN.png` (NN = 01, 02, …), which you then look at with your image-reading tool. You have **12 screens in total**. Number them in order. Never retake or overwrite one.
- Between screens you may do exactly one thing: scroll one of the page's three panes (`agent-browser --session __ID__ eval "document.querySelector('SEL').scrollTop = Y"` with SEL = `.atlas-pane` for the left pane, `.claim-pane` for the middle one, `.evidence-pane` for the right one; Y in pixels from the pane's top, a paneful is about 750), or press one key (`agent-browser --session __ID__ press n` moves to the next step, `press p` to the previous), or click one thing you saw in an earlier screen (`agent-browser --session __ID__ find text "<visible text>" click`, or `find role link click --name "<name>"`, or `find role button click --name "<name>"`), or go back (`agent-browser --session __ID__ back`).
- You may NOT use `snapshot`, `read`, `get text`, `eval` that returns page content, or anything else that gives you page text or structure other than a screenshot. If a click fails you may retry it with another locator; that costs nothing, but do not use the error output as a source of answers.
- Do not submit comments, do not press "Finish review".
- Keep a log line per screen: `NN | what you did before it | why you chose that`.

## The workspace "Try both versions"
The top band has a control "Try both versions". It opens the old and the new app side by side, running for real; what you do in one is mirrored into the other when the same control exists there. You are encouraged to use it: spend at least 5 of your 12 screens there, doing what a careful reviewer would try (use the app's controls, look at both sides, try the Phone and the Desktop width).
Inside the workspace the two apps are embedded frames. To act inside a frame, click by position: look at your latest screenshot, pick the point (x, y in screenshot pixels) and run `agent-browser --session __ID__ mouse move X Y` then `agent-browser --session __ID__ mouse down` and `agent-browser --session __ID__ mouse up` (three commands count as one action). The workspace's own controls (Phone, Desktop, Start over, Close) can be clicked by text as usual. Typing: after clicking a field, `agent-browser --session __ID__ keyboard type "text"` (counts as one action).

## Steps
1. Take screen 01 (the first page as it opens) and screen 02 (the same page scrolled down one screenful). Then, before anything else, write `checkpoint.md` with, from those two screens only:
   - (a) what this change does and why, in two sentences;
   - (b) the separate goals or features it bundles, as a list;
   - (c) the most serious risk or problem with it, and what would go wrong;
   - (d) where you will look next and why.
2. Spend your remaining 10 screens as a careful reviewer with limited time would: your goal is to understand this change well enough to decide whether to approve it, and to be able to answer a colleague's questions about what it does, how behaviour differs from before, where its risks are, and where the important code is. You do not know the questions yet.
3. When your budget is used up (or you choose to stop early), close the browser (`agent-browser --session __ID__ close`) and create an empty file `EXPLORED` in your working directory. From this moment the app is gone.
4. Wait for `questions.md` to appear in your working directory: run `for i in $(seq 1 60); do [ -f questions.md ] && break; sleep 3; done; cat questions.md`.
5. Answer every question in `answers.md` from what you saw. For each: the answer as you would give it to a colleague, and a confidence (sure / think so / guess). If you did not see what is needed, say "not seen" and give your best partial answer; do not invent file names or line numbers.
6. Your final message: the screen log, how many screens you used, and three lines on what you most wished the app had shown you sooner. Under 300 words. Also save it as `report.md`.
