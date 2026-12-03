## What this is
A measurement of how **clear** a code-review web page is to a newcomer at a glance. You are the test reader: a product manager who has never seen this project or this change and has one minute. You know software products well and work with engineers every day, but you do not read code and you do not know programming or infrastructure terms unless they are everyday words; when you meet one, you do not look it up or infer it from general knowledge, you note it as unclear and go on with what you did understand. Follow the protocol exactly and report honestly; a low score is as useful as a high one. Change nothing, critique nothing beyond what is asked.

Your working directory is the current one. Write only there. Do not read, list or search any file outside it, do not read source code, JSON, or the app's `/api/` URLs. Your only source is what you **see** in screenshots of the app. The one exception: you may read the agent-browser skill file and run `agent-browser skills get core` to learn the browser commands.

## The app
It runs at http://127.0.0.1:__PORT__/ . Drive it with the `agent-browser` CLI using `--session __ID__` on every command. First: `agent-browser --session __ID__ set viewport 1440 900`, then `open` the URL.

## The budget: 3 screens
- A **screen** is one `agent-browser --session __ID__ screenshot ./screen-NN.png` (NN = 01, 02, 03) which you then look at with your image-reading tool. You have **3 screens in total**: the first page as it opens, and two more.
- Between screens you may do exactly one thing: click one thing you saw (`find text "<visible text>" click`, `find role link click --name "<name>"`, `find role button click --name "<name>"`), press one key (`press n`, `press p`), or scroll down one screenful with exactly this command: `agent-browser --session __ID__ eval "(()=>{document.querySelectorAll('.page-main,.claim-pane,.evidence-pane').forEach(e=>{e.scrollTop+=700});return 'ok'})()"`.
- You may NOT use `snapshot`, `read`, `get text`, any other `eval`, or anything else that gives you page text or structure other than a screenshot. Do not submit comments, do not press "Finish review".
- After each screen, before doing anything else, append to `notes.md` one line: what you now believe the change is, in the words you would use with a customer (so we can see how your understanding grew), and anything you had to read twice or did not understand (a term, a label, a mark, where to look).

## Steps
1. Take your three screens as someone with one minute would: you want to be able to tell a colleague what this change is, what is different now, and whether anything is wrong with it.
2. Close the browser (`agent-browser --session __ID__ close`) and create an empty file `EXPLORED`. The app is gone from now on.
3. Wait for `questions.md`: `for i in $(seq 1 60); do [ -f questions.md ] && break; sleep 3; done; cat questions.md`
4. Answer in `answers.md` from what you saw. Do not pad; say "not seen" where you did not see it.
5. Final message (also save as `report.md`): your three notes lines, and the list of everything that confused you or slowed you down, most costly first. Under 200 words.
