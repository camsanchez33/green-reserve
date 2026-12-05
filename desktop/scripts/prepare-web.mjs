// Copies the brand's cream stacked lockup into the app's bundled launch page before a build, so the app shows the
// same lockup as the site's opening splash without keeping its own copy (BRAND-2: regenerate brand files only with
// scripts/brand/build-brand.py). Run by tauri's beforeBuildCommand / beforeDevCommand.
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
copyFileSync(join(desktop, '..', 'public', 'brand', 'lockup-stacked-cream.svg'), join(desktop, 'web', 'lockup.svg'));
console.log('web/lockup.svg copied from public/brand/lockup-stacked-cream.svg');
