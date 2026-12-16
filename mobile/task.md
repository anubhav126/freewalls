# Task: Improve privacy, UI and UX in Free Walls

Free Walls is a free wallpaper app where users browse, favorite, download and publish their own photos. It has three tabs (Explore, Favorites, Profile) and an upload sheet. Screenshots are attached.

## Ground rules
- Read the codebase first and summarize the stack and how uploads, storage and serving currently work. Then implement the phases below in order, with a separate commit for each.
- Keep the existing visual style: monochrome, rounded corners, minimal. Reuse existing components and support light and dark mode.
- Don't change backend logic or the data model without asking me, except as required for Phase 1.

---

## Phase 1: Strip GPS location (highest priority)

We serve users' original photos, which can contain the exact coordinates where they were taken. No public file or API response may expose this.

**Pipeline**
1. Upload the file to private storage using a short-lived signed URL and set its status to `processing`.
2. A server-side worker removes EXIF GPS tags, XMP location tags and IPTC location fields using ExifTool or an equivalent lossless tool. Do not re-encode the original image.
3. The worker re-reads the file to verify that no location data remains. If stripping or verification fails, set the status to `failed` and do not publish.
4. On success, generate thumbnails from the clean file, move the files to public storage and set the status to `published`.
5. Delete the raw upload. Auto-expire failed or abandoned uploads within 24 hours.

**Requirements**
- Serve files through the CDN from public storage only.
- Preserve orientation, color profile, camera model, shutter speed, ISO, aperture and focal length.
- Keep coordinates out of the database, API responses, logs, filenames and auto-generated titles or tags.
- Cover every entry point, including photo replacement, for JPEG, HEIC, PNG and WebP. Reject any format we can't safely clean.

**Existing photos:** Scan all published files, including thumbnails, and report how many contain location data. Don't modify them yet. Propose a backfill plan that includes purging the CDN cache, and wait for my approval.

---

## Phase 2: App-wide fixes
- Move the upload `+` into the tab bar as a center action. It currently floats over content.
- Increase the tab bar's blur/opacity so the labels stay legible, and give every scroll view enough bottom padding to clear the tab bar and safe area.
- Collapse the header on scroll.
- Remove the dark mode icon from the header. Appearance settings already cover it.
- Give all icon buttons, including hearts, a minimum 44x44pt tap target.
- Use one term and icon per action: heart = Favorite, down arrow = Download. If likes and saves are separate in the data model, tell me before merging them.
- If we're shipping on the App Store, add Sign in with Apple alongside Google.

---

## Phase 3: Screens

**Explore**
- Change the search placeholder to "Search wallpapers".
- Replace the sort chips with one Sort & Filter button beside the search bar that opens a bottom sheet. Include the currently cut-off "All" filter and a new Phone / Desktop filter based on aspect ratio. Keep tags as the only chip row.
- Show only the title and photographer on grid cards.
- Load compressed thumbnails with skeleton or blur placeholders. Fetch the original file only on download.
- Add pull-to-refresh.

**Wallpaper detail (create it if it doesn't exist)**
- Full-screen preview with a Lock Screen / Home Screen toggle, including clock and app icon overlays.
- A prominent Download button, plus resolution and device info.
- After a download on iPhone, show a short guide on how to set the image as wallpaper.

**Favorites**
- Use "Favorites" as the page title.
- Hide search, sort and tags until the user has at least 10 favorites.
- Remove the red count badge from the tab.
- Add an empty state: "No favorites yet" with a "Browse wallpapers" button.

**Profile**
- Remove the header Sign In button on this screen.
- For guests, show only the sign-in card and Preferences. Hide stats and My Uploads.
- Remove "Refresh Catalog", since Explore will have pull-to-refresh.
- Show processing and failed states for items in My Uploads.

---

## Phase 4: Upload flow

Turn the single long form into two steps.

**Step 1: Choose photo**
- Show only the header, the photo picker and the line "Pick a photo you took. We'll fill in the details."
- No sign-in card, no Publish button and no "Native iOS EXIF auto-detected" copy.

**Step 2: Review and publish**, in this order:
1. Large photo preview with a "Change photo" button
2. Title, prefilled and editable, without the "Auto-decided" copy
3. Tags as editable chips
4. Collapsed "Camera details" row with a summary like "iPhone 17 Pro · 24mm · f/1.8". Expanding it shows Camera/Phone, model, shutter speed, ISO, aperture and focal length. Show "Not detected" for missing values.
5. "Credited as {name}" once the user is signed in
6. Small text: "By publishing, you confirm you took this photo and that anyone can download it for free."
7. A "Publish" button, or "Sign in to publish" if signed out. Preserve the photo and all edits through sign-in.

**States**
- Show upload progress and block double submissions.
- Show "Processing your wallpaper" while the worker runs, and "View wallpaper" only after it's published.
- On failure, keep all input and show a Retry button.
- Warn, but don't block, if the photo is landscape or low resolution.
- Ask before discarding if the user closes or swipes down after picking a photo.
- Extend the footer background to the bottom of the screen to remove the mismatched gray strip.

---

## Test before you finish
- [ ] Geotagged JPEG and HEIC files are published with no location data
- [ ] A photo with no EXIF publishes normally
- [ ] A corrupt file is rejected
- [ ] Image quality, colors and orientation are unchanged
- [ ] An upload sent directly to the API is still stripped
- [ ] Raw uploads are not reachable by any public URL
- [ ] A signed-out user can pick a photo, sign in and publish without losing edits
- [ ] A network failure mid-upload can be retried
- [ ] UI works at 375px and 430px, in light and dark mode, as a guest and signed in
- [ ] Nothing is hidden behind the tab bar or safe areas

When you're done, summarize what you changed and flag anything you skipped.