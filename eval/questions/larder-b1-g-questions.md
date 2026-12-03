# Comprehension questions: pantry app change (Larder)

Answer from what the review app shows you. Do not guess from general knowledge.

1. In one sentence: why does this change exist?
2. List the separate things this change does (each independent goal or feature), as completely as you can.
3. An item was added without an expiry date. How does it appear in the list now?
4. The household has 4 eggs with "shop when down to" set to 6, and 2 packs of spaghetti with it set to 2. They open the Shopping list tab and click "Copy as text". What did they have before this change, and what do they see and get on the clipboard now?
5. A user wants to remove an item. What exactly happens when they click, before and now?
6. What is the most serious problem the author flagged? Give the file and line, and say in one sentence what goes wrong and when.
7. Name two behaviours of the new code that no test covers.
8. Find the code that decides whether an item gets a "Use soon" or an "Expired" badge (including how many days count as soon). Give the file and the approximate lines.
9. How does the item list look on a phone-width screen now compared with before?
10. Which parts of the change are purely mechanical and can be skimmed? Name the files.
11. A reviewer wants to accept everything except the shopping list. List every file, with rough line ranges where only part of a file is concerned, that would have to be reverted or edited to take the shopping list out.
12. Which files does the "add and edit items in a dialog" goal touch (page code, markup, styles, server, tests)? List them all, and say for each what it contributes.
13. Would you approve this change as it is? If not, name what must change before it can be merged, most important first (at most three things).
14. Review the review itself: was everything the page told you correct? If you believe any finding or claim on the page is wrong, or not supported by the code or captures you saw, name it and say what you saw that contradicts it. If you saw nothing wrong with the page, say so.
