#!/usr/bin/env node
/**
 * アイコンの PNG を、SVG から作る（FR12.2・NFR9。U10）。`@resvg/resvg-js`（devDependency）を使う。
 *   icon-light.png         … iOS のふつうの表示（1024 px。白い地）。app.json の icon・ios.icon.light
 *   icon-dark.png          … iOS の暗い表示（1024 px。黒い地）。ios.icon.dark
 *   icon-tinted.png        … iOS の色をつける表示（ふつうの表示の白黒をそのまま使う）。ios.icon.tinted
 *   android-foreground.png … Android のアダプティブアイコンの前の絵（1024 px。透明な地）
 *   android-monochrome.png … Android のテーマのアイコン（単色。1024 px。透明な地）
 *   store/app-store-1024.png … App Store の掲載用（1024 px。ふつうの表示から）
 *   store/google-play-512.png … Google Play の掲載用（512 px。ふつうの表示から）
 * 使い方：npm run make-icons
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'icon');

const jobs = [
  { svg: 'icon-light.svg', out: 'icon-light.png', size: 1024 },
  { svg: 'icon-dark.svg', out: 'icon-dark.png', size: 1024 },
  { svg: 'icon-light.svg', out: 'icon-tinted.png', size: 1024 },
  { svg: 'android-foreground.svg', out: 'android-foreground.png', size: 1024 },
  { svg: 'android-monochrome.svg', out: 'android-monochrome.png', size: 1024 },
  { svg: 'icon-light.svg', out: 'store/app-store-1024.png', size: 1024 },
  { svg: 'icon-light.svg', out: 'store/google-play-512.png', size: 512 },
];

mkdirSync(join(dir, 'store'), { recursive: true });
for (const { svg, out, size } of jobs) {
  const png = new Resvg(readFileSync(join(dir, svg)), { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(join(dir, out), png);
  console.log(`${out} (${size}px)`);
}
