# Ledger — plan: docs/superpowers/plans/2026-11-30-blur.md
Task 1+2: complete (commits 2707991, d88b7ed, e7f3cb3; npm test 207/207, smoke 244/244, check-package 10/10) — subagent, verified here.
Task 2: Ruling (implementer): smoke runner timeout 90→180 s, and a killed or errored step now fails — before, a timed-out step could exit 0 and look green (Electron exits 0 on SIGTERM); earlier runs finished well under 90 s, so past results stand — cost if wrong: none.
Task 2: Ruling (implementer): mosaic cells align to the screen, not to a rotated box (the clip is still rotated); partly off-screen smooth blurs repeat edge pixels on screen only — cosmetic — cost if wrong: none for exports.
Task 2: Ruling (implementer): mixed selections: colour/opacity changes skip blurs; ぼかし方/強さ apply to blurs only — cost if wrong: none.
Setup: Ruling: package-lock.json synced with the engines field in its own commit — cost if wrong: none.
Final review: 1 Critical, 0 Important.
Final: fixed (Critical, privacy) selection PNG copy/save leaked the unblurred image when the image was selected but the blur over it was not — unselected blurs above the selection that overlap its box (+padding) are always drawn, the box still comes from the selection — unit withBlursOver and smoke (a) copy and (d) save RED→GREEN, (b) size kept, (c) blur below not added
Final: fixed (re-graded Minor→Important: the feature exists to hide information) a failed blur (no scratch context, filter not applied) left the original visible — failures now fill the rotated clip with opaque #808080 — smoke with patched OffscreenCanvas filter/getContext RED→GREEN; suite 208/208, smoke 251/251
Final: minor (deferred): at extreme zoom (e.g. 3000%, strong) the on-screen read margin is capped, ~5% sharp at the box edge on screen only; exports unaffected
Final: minor (deferred): a hand-edited file with a transparent background makes the blurred layer partly see-through in exports
Final: minor (deferred): weak blur/mosaic can leave large text readable (README now says use 強 for secrets)
Final: minor (deferred): Ctrl+C copies the selection as JSON including the original image data (not a PNG; out of scope)
