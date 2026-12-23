# Free Walls — "Vibe-Coded" Component Audit & Scorecard

An unvarnished design and code review marking **which components look AI-generated ("vibe-coded") vs. genuinely crafted**, why they look that way, and exactly what to simplify or strip in [**Phase 3**](./phases/phase-3-craft-cleanup.md).

> [!NOTE]
> **Why things look "vibe-coded":** Good engineering lives underneath Free Walls (binary EXIF/location scrubbers, strict Firestore rules, clean cards), **but** several top-level UI wrappers, marketing blocks, upload badges, and leftover starter files carry telltale LLM UI clichés: stacked `rounded-2xl` bordered cards-inside-cards, `01 / 02 / 03` feature pillars, repeating *"free forever · zero watermarks"* slogans, SaaS KPI stat tiles, developer strings leaking into Profile UI, and AI-stock placeholder personas.

---

## 1. Visual Scorecard Across the Codebase

```mermaid
flowchart LR
    subgraph Heavy["Heavily Vibe-Coded (Strip / Redesign First)"]
        E["EditorialSection.tsx + seoContent.ts + render.ts SSR"]
        H["HeroMasthead.tsx"]
        P["mobile/ProfileView.tsx"]
        S["mobile/SplashOverlay.tsx"]
        C["curatedWallpapers.ts + aistudio assets + Aperture/react-example leftovers"]
    end

    subgraph Moderate["Moderately Vibe-Coded (Tighten Copy & Box Nesting)"]
        D["WallpaperDetailModal.tsx (Web + Mobile)"]
        U["UploadModal.tsx (Web + Mobile)"]
        F["FilterToolbar.tsx + mobile/SortFilterSheet.tsx"]
        N["mobile/LiquidGlassNavbar.tsx + mobile/App.tsx"]
    end

    subgraph Clean["Authentic & Minimal (Keep)"]
        HD["Header.tsx & BrandLogo.tsx"]
        WC["WallpaperCard.tsx (Web & Mobile) & WallpaperGrid.tsx"]
        LG["LegalPage.tsx & ErrorBoundary.tsx"]
        BE["api/* Media Sanitizer, Auth & firestore.rules"]
    end
```

---

## 2. File-by-File Component Marking Table

### 2.1 Web UI Components & Copy (`src/components/`, `src/data/`, `api/render.ts`)

| Status | File | Why It Looks Vibe-Coded (Exact Evidence) | How to Make It Look Intentional & Human-Crafted |
| :--- | :--- | :--- | :--- |
| 🔴 **Heavy** | [`src/components/EditorialSection.tsx`](../src/components/EditorialSection.tsx)<br>[`src/data/seoContent.ts`](../src/data/seoContent.ts)<br>[`api/render.ts`](../api/render.ts#L250-L360) | **Classic AI SaaS bento block:** 3 equal bordered `rounded-2xl` feature cards with top-left `h-10 w-10` icon square, monospace `01` / `02` / `03` counter badges, bold SEO keyword stuffing, arrow pill buttons at the bottom of every card, plus a boxed *"Like sharing ad-free photography? Spread Free Walls..."* share bar. (`FW-04` renamed `"Desktop 4K Wallpaper Gallery"` to `"Desktop Wallpapers"`, yet copy still mentions `"4K monitors"` even for smaller uploads and claims Apple Sign-In in web editorial prose.) | Replace the 3 boxed icon-numbered cards with a **quiet, flat 3-column typographic footer/editorial prose band** (subtle top divider, concise real photography notes, plain text links—zero bordered cards, zero `01/02/03` numbers, zero icon boxes, and accurate web vs. mobile claims). Keep compact inline text share links or drop the prompt card. |
| 🔴 **Heavy** | [`src/components/HeroMasthead.tsx`](../src/components/HeroMasthead.tsx) | **Landing-page hero bloat above an app gallery:** Eyebrow buzzword row `"Community wallpaper archive · Free forever · Zero watermarks · Original quality"`, giant `<h1>` with CSS `capitalize`, and a paragraph repeating `"original photography made for every screen, free forever"` right below it. Pushes photos down past the fold on phones. | Collapse into a **tight single-line gallery title + concise 1-line subtitle**, move Light/Dark toggle & Sign-in into [`Header.tsx`](../src/components/Header.tsx), remove `capitalize` (use sentence case), and drop repetitive eyebrow slogans so photos appear right at the top. |
| 🟡 **Moderate** | [`src/components/WallpaperDetailModal.tsx`](../src/components/WallpaperDetailModal.tsx) | Clean dark stage (`FW-05` improved sticky Download details with format/size), **but** carries remaining clichés: eyebrow `"{orientation} wallpaper · {qualityTier} · Free forever"`, bordered grey box around EXIF `<dl>` inside an already-bordered modal, plural bug `"1 full-res downloads"` (`FW-10`), bottom lightbox hint `"Click or scroll to zoom · Esc to close"`, and 1,268-line monolith structure. | Show exact dimensions + ratio cleanly instead of `"Free forever"`, strip nested card borders around the EXIF table (use hairline dividers), fix `download` / `downloads` grammar (`FW-10`), and extract Lightbox to its own component. |
| 🟡 **Moderate** | [`src/components/UploadModal.tsx`](../src/components/UploadModal.tsx) | **Debug-console telemetry leaking into UI:** Pulsing emerald/amber/blue status dots + `"Visual mood fallback · Sign in for AI detection"`, nested card boxes (`"Credited as {name}"` boxed in `rounded-xl border`), and 1,291 lines in one file. | Quietly prefill Title & Tags with just a clean `Re-detect` / `Suggest title` button—hide internal fallback mechanism names (`visual-mood`, `smart-exif`) from end users, and turn `"Credited as {name}"` into plain subtle footer text. |
| 🟡 **Moderate** | [`src/components/FilterToolbar.tsx`](../src/components/FilterToolbar.tsx) | `"My Uploads"` shows a **3-card SaaS KPI widget** (`Published \| Favorites \| Downloads`) and `"Primary gear"` badge; `"Sort & Filter"` duplicates `"All"` / `"Phone"` under both `"Shot on"` and `"Screen Ratio"`; decorative `/` shortcut chip in search. | Replace 3 KPI boxes with a single inline text summary, clarify `"Captured with"` vs `"Orientation"` with proper radio roles, and surface All / Desktop / Phone cleanly. |
| 🟢 **Clean** | [`src/components/Header.tsx`](../src/components/Header.tsx) | Restrained sticky 64px top bar, plain text nav links, crisp `Upload` button. | Optionally fold Theme toggle & Google Sign-in cleanly here when slimming HeroMasthead. |
| 🟢 **Clean** | [`src/components/WallpaperCard.tsx`](../src/components/WallpaperCard.tsx) | Minimal photo-first masonry card: pure image + subtle hover/focus scrim + two corner actions + only Title and Photographer below. | Keep intact (add `FW-01` Retry recovery if preview fails). |
| 🟢 **Clean** | [`src/components/WallpaperGrid.tsx`](../src/components/WallpaperGrid.tsx) | Clean chunked CSS grid masonry, quiet monochrome empty states, understated skeleton blocks. | Keep intact. |
| 🟢 **Clean** | [`src/components/BrandLogo.tsx`](../src/components/BrandLogo.tsx) | Bespoke geometric viewfinder + mountain SVG mark. Subtle, distinctive, cohesive across dark/light. | Keep intact. |
| 🟢 **Clean** | [`src/components/LegalPage.tsx`](../src/components/LegalPage.tsx)<br>[`src/data/legalContent.ts`](../src/data/legalContent.ts) | Plain, unpretentious legal reading layout. | Keep intact; add `#terms-use` anchor when wiring viewer terms links (`FW-15`). |
| 🟢 **Clean** | [`src/components/ErrorBoundary.tsx`](../src/components/ErrorBoundary.tsx) | Simple, helpful error fallback translating quota/permission exceptions. | Keep intact. |

---

### 2.2 Mobile App Components (`mobile/`)

| Status | File | Why It Looks Vibe-Coded | Fix |
| :--- | :--- | :--- | :--- |
| 🔴 **Heavy** | [`mobile/src/components/ProfileView.tsx`](../mobile/src/components/ProfileView.tsx) | Exposes internal backend fields to users (**`Database: Cloud Firestore · Live`**, **`Media Storage: Vercel Blob · Original Quality`**, **`Account ID` UID**), displays green `"Synced"` pill, 2×2 `StatTile` KPI dashboard, `"Primary gear"` strip, and promo links. | **Remove** `Database`, `Media Storage`, raw `UID`, `"Synced"` pill, and promo banner; summarize stats in a plain inline subtitle (`"8 photos · 312 downloads"`); keep `My Uploads`, `Preferences`, Sign Out, and Legal links. |
| 🔴 **Heavy** | [`mobile/src/components/SplashOverlay.tsx`](../mobile/src/components/SplashOverlay.tsx) | Artificial ~900ms animated 132×132 viewfinder corner brackets + wordmark + `"FREE FOREVER · ORIGINAL FULL QUALITY"` delay over already-cached feed data. | Remove artificial reticle animation so cached feed renders immediately after native Expo splash. |
| 🟡 **Moderate** | [`mobile/src/components/UploadModal.tsx`](../mobile/src/components/UploadModal.tsx) | Renders `sparkles-outline` `"AI vision"` / `"EXIF fallback"` badge pill next to Title and spans 1,470 lines. | Remove `"AI vision"` / `"EXIF fallback"` sparkle pill; keep clean spinner while analyzing + `Re-detect`. |
| 🟡 **Moderate** | [`mobile/src/components/WallpaperDetailModal.tsx`](../mobile/src/components/WallpaperDetailModal.tsx) | Clean stage & Share sheet, slight boxed EXIF styling & `"Loading full-res…"` / resolution pill chips. | Flatten EXIF rows with hairlines and show original size/format inside the Download bar. |
| 🟡 **Moderate** | [`mobile/src/components/SortFilterSheet.tsx`](../mobile/src/components/SortFilterSheet.tsx)<br>[`mobile/src/components/LiquidGlassNavbar.tsx`](../mobile/src/components/LiquidGlassNavbar.tsx)<br>[`mobile/App.tsx`](../mobile/App.tsx) | Ambiguous `"Shot on"` vs `"Screen Ratio"`, repeating `"Free forever · Original full quality"` header subtitle in `mobile/App.tsx` (1,494 lines). | Clean header subtitle and extract list header/skeleton subcomponents cleanly. |
| 🟢 **Clean** | [`mobile/src/components/WallpaperCard.tsx`](../mobile/src/components/WallpaperCard.tsx)<br>[`mobile/src/components/BrandLogo.tsx`](../mobile/src/components/BrandLogo.tsx) | Minimal `expo-image` cards and native geometric emblem matching web cleanly. | Keep intact. |

---

### 2.3 Starter Leftovers, Naming & Assets

| Status | File(s) | Why It Looks Vibe-Coded | Fix |
| :--- | :--- | :--- | :--- |
| 🔴 **Heavy** | [`src/data/curatedWallpapers.ts`](../src/data/curatedWallpapers.ts)<br>`src/assets/images/*.jpg` | Contains **textbook LLM synthetic author names** (`Elena Rossi`, `Kenji Takahashi`, `Claire Moreau`, `Mateo Alvarez`, `Nadia Benali`, `Liam O'Connor`) paired with 6 AI-generated starter images still copied to `dist/` even though `App.tsx` loads live Firestore. | Remove unused `curatedWallpapers.ts` & `src/assets/images/*.jpg` and clean [`vite.config.ts`](../vite.config.ts) `closeBundle` copier if unused. |
| 🔴 **Heavy** | `public/assets/aistudio/*.png`<br>[`package.json`](../package.json#L2)<br>[`server.ts`](../server.ts#L55)<br>[`security_spec.md`](../security_spec.md#L1) | Unused AI Studio PNGs in `public/assets/aistudio/`, `package.json` named `"name": "react-example"`, and old codename `"Aperture"` (`'aperture-wallpaper'`, `"Aperture server listening"`, `"Aperture Firestore Rules"`). | Delete unused `public/assets/aistudio/`, rename `package.json` `"name"` to `"freewalls"`, replace `"Aperture"` with `"Free Walls"` / `'freewalls-wallpaper'`. |
| 🟢 **Clean** | `api/*`, `src/utils/*`, `src/lib/*`, `mobile/src/utils/*`, `firestore.rules`, `tools/dev-orchestrator/*` | Solid backend/media engineering, binary parsers, JWT checks, and unit tests. | Keep intact. |
