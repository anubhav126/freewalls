export type LegalDocKind = 'privacy' | 'terms';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export interface LegalDocument {
  kind: LegalDocKind;
  title: string;
  pageTitle: string;
  description: string;
  canonicalPath: '/privacy' | '/terms';
  lastUpdated: string;
  intro: string;
  sections: LegalSection[];
}

export const LEGAL_CONTACT_EMAIL = 'aadhikari1248@gmail.com';
export const LEGAL_LAST_UPDATED = 'December 21, 2026';

export const PRIVACY_POLICY: LegalDocument = {
  kind: 'privacy',
  title: 'Privacy Policy',
  pageTitle: 'Privacy Policy — Free Walls',
  description:
    'How Free Walls handles Google and Apple authentication, strips GPS location metadata from uploaded photos, and stores favorites.',
  canonicalPath: '/privacy',
  lastUpdated: LEGAL_LAST_UPDATED,
  intro:
    'This Privacy Policy explains how Free Walls is designed to let you browse and download wallpapers without tracking or paywalls, and to protect photographers by stripping location data from uploaded photos before publication.',
  sections: [
    {
      heading: '1. Information You Provide & Authentication',
      paragraphs: [
        'You can browse wallpapers, search tags, download full-resolution files, and save local favorites without creating an account.',
        'If you choose to sign in with Google or Apple (via Firebase Authentication) to sync favorites or upload wallpapers, Free Walls receives your Firebase user ID, display name, verified email address, and optional profile photo URL.',
        'Your display name and profile photo URL are stored in Cloud Firestore and shown publicly alongside wallpapers you publish. Your email address is used strictly for account verification and upload authorization and is never published in wallpaper records.',
      ],
    },
    {
      heading: '2. Uploaded Photos & Automatic Location Removal',
      paragraphs: [
        'When you upload a photo, Free Walls reads non-location camera EXIF metadata (such as device model, focal length, aperture, shutter speed, and ISO) so visitors can view capture settings.',
        'Before any uploaded JPEG, HEIC, PNG, or WebP photo is published, our lossless metadata sanitizer strips EXIF GPS coordinates, XMP location tags, and IPTC location fields, then re-verifies that no location metadata remains. Temporary raw or staged uploads are deleted immediately after processing, and any abandoned staged files are automatically purged within 24 hours.',
        'When AI title/tag suggestion is enabled on upload, a resized preview image (without location metadata) may be sent to Google Gemini Vision solely to generate a title and descriptive tags.',
      ],
    },
    {
      heading: '3. Service Providers & Local Storage',
      paragraphs: [
        'Free Walls uses Google Firebase (Authentication and Cloud Firestore) for accounts, synced favorites, and wallpaper metadata, and Vercel / Vercel Blob for web hosting, edge thumbnail generation, and media storage.',
        'On your device, we use browser localStorage / IndexedDB (or AsyncStorage on mobile) only for functional state such as theme preference, guest favorites, cached feed previews, and mobile haptic settings. Free Walls does not sell personal data or run third-party ad tracking.',
      ],
    },
    {
      heading: '4. Managing & Deleting Your Data',
      paragraphs: [
        'You can delete any wallpaper you uploaded directly from the detail view at any time, which permanently removes its database record and stored image and thumbnail files. Guest favorites can be cleared directly on your device.',
        `To request account deletion or ask privacy questions, contact ${LEGAL_CONTACT_EMAIL}.`,
      ],
    },
  ],
};

export const TERMS_OF_SERVICE: LegalDocument = {
  kind: 'terms',
  title: 'Terms of Service',
  pageTitle: 'Terms of Service — Free Walls',
  description:
    'Terms governing wallpaper downloads, photographer upload rights, acceptable use, and copyright takedowns on Free Walls.',
  canonicalPath: '/terms',
  lastUpdated: LEGAL_LAST_UPDATED,
  intro:
    'By accessing or using the Free Walls web application or mobile app, you agree to these Terms of Service.',
  sections: [
    {
      heading: '1. Free Downloads & Permitted Use',
      paragraphs: [
        'Wallpapers on Free Walls are provided free of charge for personal use as desktop, tablet, and smartphone backgrounds without paywalls or watermarks.',
        'You may not bulk-scrape the service, bypass security or upload verification checks, hotlink storage files abusively, or redistribute photographers’ work as a competing stock or wallpaper repository.',
      ],
    },
    {
      heading: '2. Photographer Uploads & Content Ownership',
      paragraphs: [
        'By uploading a photograph to Free Walls, you represent and warrant that you took the photograph or hold all necessary rights to publish it, and that it does not infringe third-party copyrights, privacy rights, or applicable laws.',
        'You retain ownership of your photographs. By publishing a wallpaper, you grant Free Walls a non-exclusive, worldwide, royalty-free license to host, strip location metadata from, generate compressed thumbnails of, and display your image, and you grant users permission to download and use it for free as a personal wallpaper.',
      ],
    },
    {
      heading: '3. Content Moderation & Copyright Takedowns',
      paragraphs: [
        'You may replace or delete your uploaded wallpapers at any time. Free Walls may remove content or restrict accounts that upload infringing, unlawful, explicit, or abusive material.',
        `If you believe a wallpaper hosted on Free Walls infringes your copyright, email ${LEGAL_CONTACT_EMAIL} with the wallpaper URL, a description of the copyrighted work, and your contact details so we can review and remove it promptly.`,
      ],
    },
    {
      heading: '4. Disclaimers & Contact',
      paragraphs: [
        'Free Walls is provided on an "as is" and "as available" basis without warranties of continuous availability or fitness for a particular purpose. To the fullest extent permitted by law, Free Walls is not liable for indirect or consequential damages arising from use of the service.',
        `Questions about these terms may be sent to ${LEGAL_CONTACT_EMAIL}.`,
      ],
    },
  ],
};
