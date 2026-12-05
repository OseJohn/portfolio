Self-hosted web fonts (latin subset, variable weight), copied from the
@fontsource-variable npm packages. Serving them from your own server avoids
two extra connections to Google Fonts and lets the page preload them.

  inter-latin-wght.woff2           Inter           — SIL Open Font License 1.1
  space-grotesk-latin-wght.woff2   Space Grotesk   — SIL Open Font License 1.1
  jetbrains-mono-latin-wght.woff2  JetBrains Mono  — SIL Open Font License 1.1

The @font-face rules are at the top of assets/css/styles.css.
To use a different font, drop its .woff2 here and update those rules.
