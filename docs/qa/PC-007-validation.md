# PC-007 validation

108/108 automated tests pass. This includes the existing extraction, grid inventory, fleet, trader and stat suites, four catalog tests, five independent gameplay integration tests and three new economy tests.

Verified actual acceleration, steady speed and turning for the new sail choices; unchanged braking from acceleration bonuses; hull health versus armor hit results; supported ammunition validation before firing; stable queued volleys; chase fallback; refit/save ammo normalization; tier gates; fitting looted locked-tier gear; resale loss; source probabilities and expected value; and partial pickup persistence. Legacy PC-001 fixtures were migrated to the new source pools while retaining their ownership/loss assertions.

Browser smoke test at localhost:8097 with disposable StatReview profile: opened Mara, verified tier locks and ammo descriptions, purchased Falconets for160 gold (200→40), fitted them, saw Light guns returned to stash, and opened detailed stats showing1.25s reload,40% power,70% reach and135% scatter. No browser console errors. Screenshot: PC-007-falconets.png.

Personal review remains needed for real raid duration, extracted profit after crew recovery, small-hold choices and whether the differentiated fits feel rewarding. These tests verify mechanics and economy rules, not optimal balance. Existing category icons are reused for new items.
