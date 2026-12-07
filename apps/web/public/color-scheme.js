// Applies the saved light/dark choice before first paint. Loaded as a blocking script (not inline: the CSP only allows
// scripts from 'self'). No saved choice, or no JS: the meta tag stays "light dark" and the app follows the system.
try {
  var s = localStorage.getItem('color-scheme');
  if (s === 'light' || s === 'dark') {
    document.querySelector('meta[name="color-scheme"]').content = s;
    // The browser/status bar colour: keep only the theme-color tag for the chosen scheme (twin: src/colorScheme.ts).
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (tag) {
      tag.media = tag.dataset.scheme === s ? 'all' : 'not all';
    });
  }
} catch (e) {}
