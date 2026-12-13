---
type: cross
owner: build
tags: [cross]
---
# Decisions

`docs/DECISIONS.md` is Cam's full decision history, verbatim, by ID and date. The root orchestrator ([[GreenReserve]]) writes every new decision there and into the lane file it affects. Before changing behaviour in an area, grep `docs/DECISIONS.md` for that area.

Each page note lists the decision IDs named in its code (for example `REVENUE-1`, `SD-8`, `GOLFER-SIGNIN-RETIRED`); grep the ID in `docs/DECISIONS.md` for the rule. A page with an approved mockup also has its spec in `lanes/<lane>.md` and `lanes/<lane>/*-mockup.html`.
