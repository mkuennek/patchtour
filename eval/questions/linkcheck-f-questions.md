# Comprehension questions: linkcheck change

Answer from what the review app shows you. Do not guess from general knowledge.

1. In one sentence: why does this change exist?
2. List the separate things this change does (each independent goal or feature), as completely as you can.
3. A link returns HTTP 404. What did the tool do before, and what does it do now (how many requests, how much extra time)?
4. The same URL list is checked twice within an hour. What happens on the second run, for links that were fine and for links that were broken the first time?
5. What is the most serious problem the author flagged? Give the file and line, and say in one sentence what goes wrong and when.
6. Name two behaviours of the new code that no test covers.
7. Find the code that limits how many requests go to the same host at once. Give the file and the approximate lines.
8. Find the code that picks the output format and writes the report. Give the file and the approximate lines.
9. Which part of the change is purely mechanical and can be skimmed? Name the files.
10. A reviewer wants to accept everything except the on-disk cache. List every file, with rough line ranges, that would have to be reverted or edited to take the cache out.
11. Which files does the "retry a failed check" feature touch (code and tests)? List them all, and say for each what it contributes.
12. Two things in this change interact: retrying a request and the limit of requests per host. Explain what happens when they meet.
13. Would you approve this change as it is? If not, name what must change before it can be merged, most important first (at most three things).
14. Review the review itself: was everything the page told you correct? If you believe any finding or claim on the page is wrong, or not supported by the code or captures you saw, name it and say what you saw that contradicts it. If you saw nothing wrong with the page, say so.
