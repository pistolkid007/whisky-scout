# Scout 1.7.1 intake (analyst, Dec 12 2026)

**Level: Patch by the rule, unless Q1 adds a cider bucket. Kurt called it Minor; Kurt decides.**
Deciding line, §1 Patch: "adjusts something that already exists". BREWS (dev/index.html:632) is a data table. The
menu path (applyMenu :639, chips :726, task Part 1/3) and lineup-only (MENU_SEED :635, samadams) already exist. Changing
the menu task's prompt edits an existing job; it is not a new one. No new control, stored key or job. It **becomes Minor**
if Q1 = new `cider` taste bucket (new P.likes key, stored in ws_profile) or Q5 = a second scheduled job. Staying Minor
is allowed (go up when in doubt). It only costs process, and the version stays 1.7.1 (a patch would be 1.6.2).

**Request**: "Whisky Scout 1.7.1-dev1 (minor release)... add breweries to BREWS in dev/index.html and to the menu
task. downeast… trillium… nightshift… harpoon… samadams: no change… Dev build on /dev/ only; friends' copy stays
on 1.6.1 until I say release." (full text in STATE/coordinator prompt)

**Done means**
1. dev/index.html BREWS has downeast, trillium (`n:'Trillium'`, so it merges with tr_* at :446-449), harpoon
   (`n:'Harpoon'`, merges with ml_harpoon :496), plus nightshift if Q5 says so. Root index.html is byte-identical to main.
2. Harpoon shows "lineup only, no online prices" from a new MENU_SEED entry. Its row uses ml_harpoon, not a duplicate.
3. After the first data write, data.json and dev/data.json are identical and have menus.downeast and menus.trillium with
   ≥1 priced item each. The 8 existing menu keys are unchanged except for the normal refresh.
4. Root 1.6.1 loaded against the new data.json shows the same 8 menu chips as before and no console errors.
5. `SCHEMA` stays 2 (:502). No new localStorage key in the diff.
6. Menu task Part 1 has one line per new brewery (URL, section to read, pack rule from Q2).

**Friends' copy safety: certain.** 1.6.1 asks only for `menu/`+k for k in `Object.keys(BREWS)` (:1214, :1216).
Unknown keys in data.json are never requested, and applyMenu also returns on `if(!meta…)return` (:640). seedMenus
checks `BREWS[k]` (:636). Root index.html = dev/index.html today (cmp).

**Rollback safety: likely safe.** Menus are not cached in localStorage. The only menu key is `ws_menu_look`, a timestamp
(:706-707). Ratings/nopes of new-brewery beers land in ws_brate/ws_nope under ids 1.6.1 doesn't know. 1.6.1 already
gets orphan ids from rotating Tree House beers, and RATE is only iterated at :777 (a field write). The reviewer
confirms with a run.

**Harpoon:** no harpoon lineup exists. There is only BEER_RAW ml_harpoon (est. $8.49). samadams is lineup-only through
MENU_SEED (5 items, `lineupOnly:true`). A Harpoon lineup is new built-in data in the page, so it ships in the dev build
and not in the task.

**Data:** no stored user data is added or migrated. New reference docs: artifact DB menu/downeast, menu/trillium
(± nightshift), and the same keys in both data.json files. These are additive and can be reverted by git.
Note: trillium menu prices override Canton prices for tr_* (menu applies after prices, :1217-1219). They match today ($19.20).

**Apps touched:** Scout dev page, Scout data files, menu task (trig_01JCoSCvQ4Utvb8sDnfb8mAU). No card box or tracker.

**Open questions for Kurt** (recommended answer first)
1. Ciders in a beer profile? **Rec: no new bucket.** Style "Cider" gets no bucket (bucket() :664-678 returns null),
   so ciders show with their notes and stay out of style learning. A new `cider` bucket = Minor + a new stored like.
2. Downeast price? **Rec: 4-pack price with pack "4×12oz".** applyMenu then shows the pack and skips value math (:646).
   No per-16oz conversion, which would invent a price. Skip 12/24-pack sizes, and skip $17.99 items that have no pack.
3. Trillium one location or three? **Rec: Fort Point only.** Canton already feeds tr_* through the price task (step 3b).
   Search shows Canton overlaps. Three locations would mean three task reads and duplicate rows.
4. Tree House 69 vs IPA/pale only? **Rec: keep all 69.** Only ~30 are hoppy (18 DIPA, 8 IPA, 2 pale, 2 hoppy
   other). The profile already has lager/dark buckets and Nope to hide. Trimming would be a task-only change anyway.
5. Night Shift (closed at the 7:47 ET run)? **Rec: lineup-only in MENU_SEED for now, like Harpoon.** Moving the whole task
   past noon would delay every menu. A separate noon job is a new scheduled job (Minor).

**Version:** 1.7.1-dev1 if Minor. 1.6.2 if Kurt takes Patch.
