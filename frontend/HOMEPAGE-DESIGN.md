The homepage follows a visual 60–30–10 balance of dominant pure white space, black typography and structure, and restrained emerald (#059669) accents on the main practice button, login button and headline underline. This is a visual hierarchy rather than a literal pixel-area allocation. Navigation controls have 2px corners. Black labels on emerald provide readable contrast. The original illustration is displayed in grayscale without replacing the image file.

Design review used Unslop by Damir Sokolovsky, https://heydamir.design/unslop, under CC BY 4.0. The local source is in unslop/skills/unslop. The implementation applies its spacing, typography, copy and responsive review guidance.

DM Sans is self-hosted under the SIL Open Font License. The license is included in assets/fonts/dm-sans-LICENSE.txt.

The desk illustration was generated for this homepage and exported as WebP. Resource counts reflect the catalog checked during this update and are static.

The homepage uses landing.css and home.js. Login and signup use account.css. Shared learning pages use the same white, black and emerald palette; authentication behavior is preserved. Profile editing retains the existing browser-local storage behavior. Backend-dependent progress and sign-in require the API when running the frontend alone.
