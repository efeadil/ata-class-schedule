// Copies the pdf.js files the app loads into www/vendor.
import { mkdirSync, copyFileSync } from 'node:fs';
mkdirSync('www/vendor', { recursive: true });
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) copyFileSync(`node_modules/pdfjs-dist/legacy/build/${f}`, `www/vendor/${f}`);
console.log('vendor ok');
