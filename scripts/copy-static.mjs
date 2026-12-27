#!/usr/bin/env node
/**
 * Cross-platform static asset copy for renderer (Windows/macOS/Linux).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRenderer = path.join(root, 'src', 'renderer');
const distRenderer = path.join(root, 'dist', 'renderer');
const distStyles = path.join(distRenderer, 'styles');

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyDir(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const name of fs.readdirSync(srcDir)) {
    const src = path.join(srcDir, name);
    const dest = path.join(destDir, name);
    if (fs.statSync(src).isDirectory()) copyDir(src, dest);
    else copyFile(src, dest);
  }
}

fs.mkdirSync(distStyles, { recursive: true });
copyFile(path.join(srcRenderer, 'index.html'), path.join(distRenderer, 'index.html'));
copyDir(path.join(srcRenderer, 'styles'), distStyles);