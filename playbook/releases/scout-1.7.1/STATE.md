# Whisky Scout 1.7.1 — STATE (fresh chat, Dec 12 2026)

Release files live here (whisky-scout branch `scout-1.7.1`, never merged), not in the card box repo: Scout must not
touch the card box. Agent definitions are read (only) from pistolkid007/kitchen-card-box-worker `.claude/agents/`.
Level: Minor (Kurt). Budget ≤ 450k tokens (data-only release; lower than the 600k Minor cap). Caps: analyst 80k,
designer 120k, reviewer 150k, builder 300k (builder expected far less).
Live = 1.6.1 on both pages (main @ ff4c775). Friends' copy stays on 1.6.1 until Kurt says release.

| # | Step | State |
|---|------|-------|
| 0 | Rollback branch `release-1.6.1` @ ff4c775 | done |
| 1 | Coordinator recon of brewery pages (cloud browser) → recon.md | done |
| 2 | Analyst intake.md (9705d7f; analyst 95.6k measured, over 80k cap) | done — WAITING: Kurt answers level + Q1–Q5 (STOP POINT, design starts after) |
| 3 | Designer + reviewer feasibility (together) | — |
| 4 | Kurt approves design → scope freezes | STOP POINT |
| 5 | Builder: 1.7.1-dev1, dev/index.html only, branch dev-1.7.1-dev1 | — |
| 6 | Reviewer verify; Kurt says "deploy dev1" | STOP POINT |
| 7 | Coordinator: merge dev/ to main; menu task Part 1 lines; first data write (DB + data.json + dev/data.json) | — |
| 8 | Scorecard row (measured tokens) | — |
