# raheel2k4.github.io

Personal portfolio — static HTML/CSS/vanilla JS, no build step. Hosted on GitHub Pages.

- All content lives in `data/site.json`; the site renders itself from it.
- Edit everything from the admin panel at `/admin/` (sign in with a fine-grained GitHub token that has **Contents: Read and write** on this repo only).
- Publishing from the admin commits `data/site.json`, uploads, `sitemap.xml`, `robots.txt`, the manifest, social preview image, favicons and the meta tags in `index.html` in a single commit.
- The admin folder can be renamed; all its paths are relative.

## Structure

```
index.html            404.html            site.webmanifest   robots.txt   sitemap.xml   .nojekyll
data/site.json        assets/css/site.css
assets/js/theme-init.js (frame guard + no-flash theme)   assets/js/shared.js (safe DOM/URL/Markdown)   assets/js/site.js
assets/img/           (favicon, og.png, icons — regenerated on publish)
assets/uploads/       (images and résumé uploaded from the admin)
admin/index.html      admin/admin.css     admin/admin.js
```

The previous site is preserved on the `old-site-backup` branch.
