# Mistake & Engineering Memory Log

Logged automatically by the Memory Agent whenever verification, eval judging, or human review catches an error or missed edge case.
Every agent reads matching entries before starting new work.
## M-0001: Omitted .js extensions on relative TypeScript imports in api/*.ts
- **Date:** 2026-12-21T20:16:19.656Z
- **Domain:** api-esm | **Caught by:** verifier
- **Files:** `api/render.ts`, `api/sitemap.ts`
- **Root Cause:** Vercel NodeNext ESM runtime fails module resolution without explicit .js import specifiers even when Vite passes.
- **Prevention Rule:** Always suffix relative local imports inside api/*.ts with .js and verify with NodeNext tsc.
- **Verify Check:** npx.cmd tsc --ignoreConfig --noEmit --module nodenext --moduleResolution nodenext --target es2022 --types node --skipLibCheck api/render.ts api/sitemap.ts

## M-0002: Meta description above 155 characters exceeded 1000px SERP limit
- **Date:** 2026-12-21T20:16:19.778Z
- **Domain:** seo | **Caught by:** evals
- **Files:** `src/data/seoContent.ts`, `index.html`, `api/render.ts`
- **Root Cause:** 158-char home meta description measured 1006px in SEO checker against 1000px cap.
- **Prevention Rule:** Keep all gallery meta descriptions <= 145 chars and enforce bounds in unit tests.
- **Verify Check:** npx.cmd tsx --test src/utils/*.test.ts

## M-0003: Verify stamp invalidated itself after git commit due to HEAD+status hashing
- **Date:** 2026-12-21T21:22:45.336Z
- **Domain:** hooks | **Caught by:** verifier
- **Files:** `scripts/verify_gate.mjs`
- **Root Cause:** Hashing git HEAD and status changed on commit even when file contents matched the verified state.
- **Prevention Rule:** Hash working tree content via temporary GIT_INDEX_FILE write-tree so stamps survive clean commits while changing on any edit.
- **Verify Check:** node C:/Users/aadhi/.gemini/config/plugins/dev-orchestrator/scripts/eval_runner.mjs

## M-0004: Double decodeURIComponent in api/render.ts tag route crashes on percent signs and bypasses normalizeTag
- **Date:** 2026-12-21T21:26:36.355Z
- **Domain:** ssr-seo | **Caught by:** verifier
- **Files:** `api/render.ts`, `src/data/seoContent.ts`
- **Root Cause:** URL.searchParams.get() already percent-decodes once; calling decodeURIComponent again throws URIError on '%' and lacks normalizeTag cleanup.
- **Prevention Rule:** Never double-decode searchParams; normalize tag params cleanly with normalizeTag before rendering SSR metadata or headings.
- **Verify Check:** npx.cmd tsx --test src/utils/*.test.ts

## M-0005: Unbounded tag/wallpaper truncation breached 145-char limit and risked lone UTF-16 surrogates
- **Date:** 2026-12-21T21:26:36.482Z
- **Domain:** seo | **Caught by:** verifier
- **Files:** `src/data/seoContent.ts`, `src/utils/seo.ts`
- **Root Cause:** Tag templates added unclipped user tags into meta descriptions and slice(0,145) cut across UTF-16 surrogate pairs.
- **Prevention Rule:** Use code-point-safe truncation (Array.from / surrogate check), sanitize empty/whitespace inputs, and clamp all tag/wallpaper descriptions <= 145 chars.
- **Verify Check:** npx.cmd tsx --test src/utils/*.test.ts

## M-0006: git add :(exclude) exited 1 when .verify-stamp.json existed and was already in .gitignore
- **Date:** 2026-12-21T21:38:06.528Z
- **Domain:** hooks | **Caught by:** verifier
- **Files:** `scripts/verify_gate.mjs`
- **Root Cause:** Git refuses explicit pathspecs referencing gitignored files during git add -A, causing computeWorkspaceSignature to fall back to non-git-workspace.
- **Prevention Rule:** Run git add -A followed by git rm -f --cached --ignore-unmatch on the stamp path inside GIT_INDEX_FILE, and run approve before the shell command that executes git push.
- **Verify Check:** node C:/Users/aadhi/.gemini/config/plugins/dev-orchestrator/scripts/eval_runner.mjs

## M-0007: Submitted changes with failing TypeScript tsc --noEmit (capturedBody narrowed to never) and overly broad whitespace-stripped alphanumeric regex rejecting multi-word titles with digits
- **Date:** 2026-12-22T09:49:07.105Z
- **Domain:** title-sanitizer-and-lint | **Caught by:** verifier
- **Files:** `src/utils/wallpaper.test.ts`, `mobile/src/utils/titleSanitizer.ts`, `api/_lib/imageVision.ts`
- **Root Cause:** Closure-mutated null variables narrow to never under TS 7.0.2 CFA, and applying single-token hex/alphanumeric heuristics after stripping spaces rejects titles like '4K Mountain Sunrise' and 'Tokyo Neon Lights 2025'.
- **Prevention Rule:** Run npm run lint after every edit, store closure-assigned test values in mutable wrapper objects, and apply single-token hash/ID regex heuristics only per token cleanly before space collapse.
- **Verify Check:** npm.cmd run lint && npx.cmd tsx --test src/utils/*.test.ts && npx.cmd tsx --test mobile/src/utils/*.test.ts

## M-0008: Space-collapsed hex heuristic in imageVision.ts rejected valid multi-word digit titles (Cafe 2025, A Decade 1999) repeating M-0007, and test suite skipped promised 413/400/data-URI mismatch, getWallpaperDetailUrl, and api/thumb clamping boundary assertions
- **Date:** 2026-12-22T15:18:51.763Z
- **Domain:** image-analysis,tests | **Caught by:** judge
- **Files:** `api/_lib/imageVision.ts`, `src/lib/imageAnalysis.ts`, `mobile/src/utils/titleSanitizer.ts`, `src/utils/wallpaper.test.ts`, `api/thumb.ts`
- **Root Cause:** compactHex checked /^[0-9a-f]{8,}$/i without !hasSpaces, and test comment claimed oversize coverage without writing assertions for >2.5M base64 or thumb/detail helpers
- **Prevention Rule:** Never apply hex-character regexes across space-collapsed multi-word strings without !hasSpaces or all-token hex checks; verify every boundary named in test descriptions or helper contracts has an explicit runtime assertion
- **Verify Check:** npx.cmd tsx --test src/utils/*.test.ts; npx.cmd tsx --test mobile/src/utils/*.test.ts

## M-0009: The Codex shell gate blocked read-only git merge-base as a merge
- **Date:** 2026-12-22T16:56:08.808Z
- **Domain:** hooks | **Caught by:** verifier
- **Files:** `tools/dev-orchestrator/scripts/verify_gate.mjs`, `tools/dev-orchestrator/scripts/eval_runner.mjs`
- **Root Cause:** A regex word boundary also matches the hyphen in a Git subcommand
- **Prevention Rule:** Match the entire protected subcommand and test similar read-only subcommands
- **Verify Check:** node tools/dev-orchestrator/scripts/eval_runner.mjs

## M-0010: Offline Firestore replaced a populated gallery with an empty cache during focus testing
- **Date:** 2026-12-22T20:58:44.450Z
- **Domain:** gallery | **Caught by:** verifier
- **Files:** `src/lib/firebase.ts`, `src/App.tsx`
- **Root Cause:** A cache-only empty query was treated as an authoritative empty server response
- **Prevention Rule:** Keep the initial gallery when a Firestore snapshot is empty and fromCache; respect live empty results
- **Verify Check:** Load cached /phone with Firestore offline and open the HEIC card after hydration

## M-0011: HEIC upload selection failed on WebKit without OffscreenCanvas
- **Date:** 2026-12-22T21:01:12.777Z
- **Domain:** media | **Caught by:** verifier
- **Files:** `src/utils/uploadPreview.ts`, `src/utils/heicPreview.worker.ts`
- **Root Cause:** Preview encoding used a worker API unavailable in WebKit
- **Prevention Rule:** Decode in a worker, transfer pixels to a bounded DOM canvas and preserve original dimensions
- **Verify Check:** Test HEIC file selection on WebKit, Firefox and Chromium

## M-0012: Left pure formatting helpers inline inside React/RN .tsx files and tested only happy paths and source substrings instead of runtime edge boundaries
- **Date:** 2026-12-23T15:23:46.109Z
- **Domain:** testing-edge-cases | **Caught by:** judge
- **Files:** `src/utils/vc10Phase3Craft.test.ts`, `mobile/src/utils/phase3Display.ts`, `mobile/src/utils/phase3Display.test.ts`
- **Root Cause:** UI cleanup shards placed new formatting helpers inline inside mobile .tsx components and omitted empty/0/negative/NaN/fallback runtime assertions in web tests
- **Prevention Rule:** Extract pure display/format helpers into src/utils/ or mobile/src/utils/ modules and test empty, 0, 1, 2, negative, NaN, malformed encoding, and fallback/loading states directly
- **Verify Check:** npx.cmd tsx --test src/utils/*.test.ts; npx.cmd tsx --test mobile/src/utils/*.test.ts

## M-0013: A valid non-owner download increment on a newly published photo exceeded the Firestore rules expression limit.
- **Date:** 2026-12-23T19:36:05.207Z
- **Domain:** firestore-rules | **Caught by:** verifier
- **Files:** `firestore.rules`, `firestore.rules.test.ts`, `src/lib/firebase.ts`
- **Root Cause:** Whole-wallpaper publication validation ran before the counter-only authorization branches.
- **Prevention Rule:** Validate whole records only for content edits; counter-only branches enforce minimal public-status, affected-key, and bounded-delta conditions; separate palette Action 0 from publication Action 1.
- **Verify Check:** npx.cmd tsx --test firestore.rules.test.ts

## M-0014: Photo replacement initially left stale capture fields and palette metadata from the previous original.
- **Date:** 2026-12-23T19:36:05.290Z
- **Domain:** media-metadata | **Caught by:** judge
- **Files:** `src/App.tsx`, `mobile/App.tsx`, `src/lib/firebase.ts`, `mobile/src/lib/firebase.ts`
- **Root Cause:** The replacement transaction changed media without resetting associated capture and palette fields.
- **Prevention Rule:** On replacement, update capture fields from the new original in the same transaction as media, clear unknown 35mm/palette fields via deleteField(), and write updated palette separately.
- **Verify Check:** npx.cmd tsx --test src/utils/*.test.ts mobile/src/utils/*.test.ts

## M-0015: viewerDepth written into history.state without unwinding on close or guarding tag/query/profile async popstate races
- **Date:** 2026-12-23T19:36:05.375Z
- **Domain:** viewer-navigation | **Caught by:** judge
- **Files:** `src/utils/viewerNavigation.ts`, `src/utils/viewerNavigation.test.ts`, `src/App.tsx`
- **Root Cause:** onClose cleared state instead of calling history.go(-depth) for related-photo hops while avoiding unwind on tag/query/photographer transitions.
- **Prevention Rule:** Use buildViewerHistoryStep + resolveViewerCloseTransition (viewerNavigation.ts) so closing unwinds -depth to gallery scrollY while tag/query/photographer/terms links suppress unwind.
- **Verify Check:** npx.cmd tsx --test src/utils/viewerNavigation.test.ts

## M-0016: WallpaperGrid cache-to-live hydration (30->80) reset restored visibleCount to 18 and IntersectionObserver final-batch load unmounted focused Load more without rescuing focus; direct fetch swallowed offline/error vs not-found and unmounted modal on retry
- **Date:** 2026-12-23T20:01:44.262Z
- **Domain:** gallery-navigation | **Caught by:** judge
- **Files:** `src/components/WallpaperGrid.tsx`, `src/App.tsx`, `src/lib/firebase.ts`, `src/components/UnavailableWallpaperModal.tsx`
- **Root Cause:** WallpaperGrid inferred filter changes from list length/head ID instead of explicit filterKey/resetSeq, observer omitted activeElement check on Load more button, and fetchPublicWallpaperById returned null on errors
- **Prevention Rule:** Key grid pagination resets on explicit filterKey + monotonic restoreSeq rather than array length hydration; rescue focus before IntersectionObserver removes focused Load more on final batch; distinguish lookup network failure from not-found and keep recovery dialog mounted while retrying
- **Verify Check:** npx.cmd tsx --test src/utils/task10GridOrder.test.ts src/utils/viewerNavigation.test.ts src/utils/modalFocus.test.ts

