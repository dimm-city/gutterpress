# How the 20 concepts were judged

Twenty design concepts answer the [problem statement](../problems.md). Each folder holds a `concept.md` (pitch,
the nine scenarios S1 to S9 from §8, what it removes, risks), the HTML source, one PNG per scenario and a contact
sheet, `sheet.jpg`. The result is written up in [decision.md](../decision.md).

## The judges

Five judges each took one lens:

| Judge | Lens |
|---|---|
| J1 | A non-technical novelist, 55, writing on a laptop and a desktop and co-writing with a friend. Test: on a bad day, can I tell what is wrong and fix it without fearing for my book? |
| J2 | A principal product designer, judging craft against the owner's checklist (one decision at a time, one statement and one primary action, lists are names, the author's own words, short, undoable, rare actions quiet). |
| J3 | A small press: several authors per book, an editor and a proofreader on every title, real print deadlines. |
| J4 | A data-safety and recovery engineer: can words be lost unnoticed, is "safe" ever claimed when untrue, does a one-click default throw away someone's work, can a stuck author recover alone? |
| J5 | A front-end architect (Svelte 5, CodeMirror 6, isomorphic-git): what the code already has, and whether a concept removes more than it adds. |

## The process

1. Every judge read `problems.md`, all 20 `concept.md` files and all 20 contact sheets. J3, J4 and J5 also read
   [critique.md](../critique.md).
2. Each judge picked a shortlist of about eight and opened its scenario frames (at least S1, S3, S5 and S8).
3. Each judge scored every concept from 1 to 10 with reasons that cite frames, named a top 5, listed ideas
   worth grafting from other concepts, and named fatal flaws.
4. Top 5s were counted as Borda points (5, 4, 3, 2, 1). Ties on points are broken by the average score.

The sheet for [15 Chapter ownership](./15-chapter-ownership/sheet.jpg) is broken (every tile is an empty image),
so all judges judged it from its PNG frames.

## Tally

| # | Concept | Points | Average | J1 | J2 | J3 | J4 | J5 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | [01 Status-bar sheet](./01-status-bar-sheet/) ([sheet](./01-status-bar-sheet/sheet.jpg)) | 21 | 8.3 | 8 | 8 | 8 | 8.5 | 9 |
| 2 | [08 Needs you inbox](./08-needs-you-inbox/) ([sheet](./08-needs-you-inbox/sheet.jpg)) | 20 | 8.2 | 8.5 | 8.5 | 8.5 | 7.5 | 8 |
| 3 | [20 Command palette](./20-command-palette/) ([sheet](./20-command-palette/sheet.jpg)) | 8 | 7.1 | 8 | 8.2 | 6.5 | 6 | 7 |
| 4 | [09 Chapter-centric](./09-chapter-centric/) ([sheet](./09-chapter-centric/sheet.jpg)) | 7 | 6.7 | 6 | 5.8 | 7.5 | 6 | 8 |
| 5 | [18 The line (assistant)](./18-assistant/) ([sheet](./18-assistant/sheet.jpg)) | 6 | 7.1 | 7.5 | 7.8 | 6.5 | 6 | 7.5 |
| 6 | [06 Changes workspace](./06-changes-workspace/) ([sheet](./06-changes-workspace/sheet.jpg)) | 5 | 6.7 | 6.5 | 7.3 | 5.5 | 8 | 6 |
| 7 | [03 Paragraph history in the margin](./03-paragraph-history-margin/) ([sheet](./03-paragraph-history-margin/sheet.jpg)) | 4 | 6.3 | 5.5 | 6 | 7 | 8 | 5 |
| 8 | [19 Editions and proofs](./19-editions-and-proofs/) ([sheet](./19-editions-and-proofs/sheet.jpg)) | 2 | 4.7 | 5 | 5 | 7 | 3 | 3.5 |
| 9 | [17 Book home](./17-book-home/) ([sheet](./17-book-home/sheet.jpg)) | 1 | 5.5 | 7 | 6.3 | 5.5 | 4 | 4.5 |
| 10 | [07 Activity panel](./07-activity-panel/) ([sheet](./07-activity-panel/sheet.jpg)) | 1 | 5.2 | 5 | 4.5 | 4.5 | 7 | 5 |
| 11 | [02 In the text](./02-in-the-text/) ([sheet](./02-in-the-text/sheet.jpg)) | 0 | 5.9 | 6 | 4 | 6 | 7 | 6.5 |
| 12 | [11 Compare split](./11-compare-split/) ([sheet](./11-compare-split/sheet.jpg)) | 0 | 5.5 | 5 | 5.5 | 5.5 | 6.5 | 5 |
| 13 | [04 Suggestions in the margin](./04-suggestions/) ([sheet](./04-suggestions/sheet.jpg)) | 0 | 5.2 | 5 | 5.3 | 5 | 6 | 4.5 |
| 14 | [10 Draft tabs](./10-draft-tabs/) ([sheet](./10-draft-tabs/sheet.jpg)) | 0 | 5.0 | 4.5 | 4.5 | 5 | 6 | 5 |
| 15 | [15 Chapter ownership](./15-chapter-ownership/) ([sheet](./15-chapter-ownership/sheet.jpg)) | 0 | 4.5 | 6 | 6.5 | 3.5 | 4 | 2.5 |
| 16 | [05 Apple versions](./05-apple-versions/) ([sheet](./05-apple-versions/sheet.jpg)) | 0 | 4.2 | 5.5 | 5 | 4 | 3 | 3.5 |
| 17 | [14 Keep both inline](./14-keep-both-inline/) ([sheet](./14-keep-both-inline/sheet.jpg)) | 0 | 3.8 | 4 | 4 | 4 | 3 | 4 |
| 18 | [16 Live co-editing](./16-live-coediting/) ([sheet](./16-live-coediting/sheet.jpg)) | 0 | 3.7 | 5 | 4 | 3.5 | 4 | 2 |
| 19 | [12 Branch map](./12-branch-map/) ([sheet](./12-branch-map/sheet.jpg)) | 0 | 3.5 | 3 | 3.5 | 3 | 5 | 3 |
| 20 | [13 Never ask](./13-never-ask/) ([sheet](./13-never-ask/sheet.jpg)) | 0 | 2.8 | 3 | 3.5 | 3 | 2 | 2.5 |

01 and 08 are effectively tied: 01 is first for J4 and J5 and has the higher average; 08 is first for J1, J2
and J3. Nothing else comes close.

## Each judge's top 5

| Judge | 1st (5) | 2nd (4) | 3rd (3) | 4th (2) | 5th (1) |
|---|---|---|---|---|---|
| J1 novelist | 08 | 01 | 20 | 18 | 17 |
| J2 product designer | 08 | 20 | 01 | 18 | 06 |
| J3 small press | 08 | 01 | 09 | 19 | 03 |
| J4 data safety | 01 | 06 | 03 | 08 | 07 |
| J5 front-end architect | 01 | 09 | 08 | 18 | 20 |

## Fatal flaws

A fatal flaw is one a judge said rules the concept out. No judge named one for 01, 08, 20, 09, 18, 06 or 03.

| Concept | Named by | Flaw |
|---|---|---|
| [13 Never ask](./13-never-ask/) | All 5 | The newer edit silently overwrites a co-author's words, an editor's whole pass and style changes; only a toast reports it. Breaks "a same-passage clash is asked" (ADR 0010) and success criterion 9. |
| [14 Keep both inline](./14-keep-both-inline/) | All 5 | Undecided places are left out of the PDF, so a paid print run can go out with holes (S9 makes "Make print PDF" the primary anyway). Alternatives markup is written into everyone's files. Each clash is a bordered box, a rejected pattern. |
| [15 Chapter ownership](./15-chapter-ownership/) | All 5 | Chapter locks leave authors stuck when the owner is away or a long draft is open; "Write here anyway" brings the split back. Needs server-side lock and presence tracking that GitHub cannot provide and real git users ignore. |
| [16 Live co-editing](./16-live-coediting/) | All 5 | Needs a live editing service beside the git copy (build and running cost), against offline-first. Newest wins changes a co-author's words before anyone is asked. |
| [12 Branch map](./12-branch-map/) | J1, J2, J3, J5 | A git branch graph dressed as a transit map, with colour carrying meaning and a new word, "Join". Unreadable at 40 places (S4). |
| [05 Apple versions](./05-apple-versions/) | J2, J3, J4, J5 | Whole pages side by side hide small edits; "Keep This Version" silently drops every place the author did not click (S4). The dark Time Machine (S7) breaks the app's look; clicking rendered pages needs reverse mapping that breaks on reflow. |
| [19 Editions and proofs](./19-editions-and-proofs/) | J2, J4, J5 | "Make proof 5" settles every open clash as a hidden side effect (S3). Restore points exist only at exports. It replaces Read and Publish. |
| [07 Activity panel](./07-activity-panel/) | J1, J2 | A narrow panel of rows with small buttons, the rejected pattern, which takes the preview's place on a laptop. |
| [11 Compare split](./11-compare-split/) | J1, J5 | The rejected two-column layout with cryptic ← → arrows, and a Compare mode in the toolbar even on a normal day. |
| [02 In the text](./02-in-the-text/) | J2 | Each clash is a bordered box with buttons inside the markdown editor, a rejected pattern. |
| [04 Suggestions in the margin](./04-suggestions/) | J1 | "Saved online" sits in the status bar every day, and clashes are red and green redlines over markdown. |
| [10 Draft tabs](./10-draft-tabs/) | J2 | A two-column paragraph split with dragging, close to the rejected table, needing about 1,000 px. |
| [17 Book home](./17-book-home/) | J4 | While writing, four days of unsent work show only as a dot on Home; the real message lives on a page the author has left. |
