# Product maps

One folder per feature area. Each maps the real problems authors have before any screen is designed, so
designs can be judged against them and the work can be revisited later.

A feature folder holds:

- `problems.md`: who uses the feature, their jobs as user stories ("When …, I want to …, so I can …"),
  the workflows, which situations need the author's attention and which never should, hard constraints,
  and success criteria a design can be tested against.
- `critique.md`: an adversarial review of `problems.md`, with the corrections it led to.
- `research/`: how the app serves each job today, subsystem by subsystem, with file references.
- `mockups/`: design concepts (HTML source and rendered images) and how they were judged.
- `decision.md`: the concept chosen, why, and what was left out.

Features mapped so far:

- [Sync and drafts](./sync-and-drafts/): keeping a book safe, working on several computers, writing
  with co-authors and editors, drafts, going back in time, and recovering when something breaks.
