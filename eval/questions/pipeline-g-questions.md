# Comprehension questions: delivery pipeline change

Answer from what the review app shows you. Do not guess from general knowledge.

1. In one sentence: why does this change exist?
2. List the separate things this change does (each independent goal or feature), as completely as you can.
3. A commit lands on the main branch and goes all the way to production. Which stages ran, in which order, before this change, and which run now? Where do the database migrations run in each case?
4. During a production release, the new version turns out to be broken: its health endpoint answers with errors. What happened before this change, and what happens now? Say which version the production pods run at the end, and how the pipeline job ends.
5. A developer opens a pull request, pushes two more commits to it, and then closes it without merging. What happened before this change, and what happens now, at each of these moments?
6. What is the most serious problem the author flagged? Give the file and line, and say in one sentence what goes wrong and when.
7. Name two behaviours of the new code that no test covers.
8. Find the code that decides which test files a CI test job runs. Give the file and the approximate lines.
9. Find the code that decides whether the canary is healthy enough to promote (how many checks, how far apart, what counts as a failure). Give the file and the approximate lines.
10. Which parts of the change are purely mechanical and can be skimmed? Name the files.
11. A reviewer wants to accept everything except the pull-request previews. List every file, with rough line ranges where only part of a file is concerned, that would have to be reverted or edited to take previews out.
12. Which files does the "database migrations as a separate step" goal touch (code, pipeline definitions, chart, tests)? List them all, and say for each what it contributes.
13. Would you approve this change as it is? If not, name what must change before it can be merged, most important first (at most three things).
14. Review the review itself: was everything the page told you correct? If you believe any finding or claim on the page is wrong, or not supported by the code or captures you saw, name it and say what you saw that contradicts it. If you saw nothing wrong with the page, say so.
