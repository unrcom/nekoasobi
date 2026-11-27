/**
 * アイコン（FR12.2・NFR9.1・NFR9.2）。SVG の元の絵は、いつも確かめる。
 * PNG は、本人が `npm run make-icons` を打ったあとに確かめる（まだなら、「PNG がない」の項目が失敗する）。
 */
import * as fs from 'fs';
import * as path from 'path';

const dir = path.resolve(__dirname, '../../assets/icon');
const read = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8');

const SVGS = ['icon-light.svg', 'icon-dark.svg', 'android-foreground.svg', 'android-monochrome.svg'];
const PNGS: { file: string; size: number }[] = [
  { file: 'icon-light.png', size: 1024 },
  { file: 'icon-dark.png', size: 1024 },
  { file: 'icon-tinted.png', size: 1024 },
  { file: 'android-foreground.png', size: 1024 },
  { file: 'android-monochrome.png', size: 1024 },
  { file: 'store/app-store-1024.png', size: 1024 },
  { file: 'store/google-play-512.png', size: 512 },
];
const ALLOWED = ['#111111', '#ffffff', '#f5f5f5'];

describe('assets/icon（アイコン。NFR9）', () => {
  test('元の SVG が 4 つある', () => {
    for (const svg of SVGS) expect(fs.existsSync(path.join(dir, svg))).toBe(true);
  });

  test('SVG の色は、#111111・#FFFFFF・#F5F5F5 の 3 つだけ（オレンジ・テラコッタを使わない。NFR9.1）', () => {
    for (const svg of SVGS) {
      const colors = [...read(svg).matchAll(/(?:fill|stroke)="(#[0-9a-fA-F]{3,8})"/g)].map((m) => m[1].toLowerCase());
      expect(colors.length).toBeGreaterThan(0);
      for (const c of colors) expect(ALLOWED).toContain(c);
    }
  });

  test('放射状の線を描かない（line・polyline・rotate を並べた毛の絵がない。NFR9.1）', () => {
    for (const svg of SVGS) {
      const text = read(svg);
      expect(text).not.toMatch(/<line\b|<polyline\b|<polygon\b/);
      // 毛のような細い線を、角度を変えて何本も並べていない（手の rotate と目の rotate だけで、10 個以内）
      expect((text.match(/rotate\(/g) ?? []).length).toBeLessThanOrEqual(10);
    }
  });

  test('単色の絵（android-monochrome）に、目玉・肉球がなく、色は #111111 だけ（NFR9.2）', () => {
    const text = read('android-monochrome.svg');
    expect(text).not.toContain('#F5F5F5');
    expect(text).not.toContain('#FFFFFF');
    expect(text.match(/<ellipse\b/g)).toHaveLength(1); // 手の先だけ
    expect(text.match(/<circle\b/g)).toHaveLength(1); // 玉だけ
  });

  test.each(['android-foreground.svg', 'android-monochrome.svg'])(
    '%s：玉と手の先が、108 dp の中の直径 66 dp の円（1024 px で半径 313 px）に入る',
    (name) => {
      const text = read(name);
      const fit = /<g id="fit" transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\) translate\(([\d.-]+) ([\d.-]+)\)"/.exec(text);
      expect(fit).not.toBeNull();
      const [, tx, ty, s, ux, uy] = fit!.map(Number);
      const ball = /<circle id="ball" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/.exec(text)!.slice(1).map(Number);
      const pawGroup = /<g transform="translate\(([\d.]+) ([\d.]+)\) rotate\([\d.]+\)">/.exec(text)!.slice(1).map(Number);
      const paw = /<ellipse id="paw" cx="0" cy="0" rx="([\d.]+)" ry="([\d.]+)"/.exec(text)!.slice(1).map(Number);
      const place = (x: number, y: number): [number, number] => [tx + s * (x + ux), ty + s * (y + uy)];
      const [bx, by] = place(ball[0], ball[1]);
      const [px, py] = place(pawGroup[0], pawGroup[1]);
      const ballReach = Math.hypot(bx - 512, by - 512) + ball[2] * s;
      const pawReach = Math.hypot(px - 512, py - 512) + Math.max(paw[0], paw[1]) * s;
      expect(ballReach).toBeLessThanOrEqual(313);
      expect(pawReach).toBeLessThanOrEqual(313);
    },
  );

  test('PNG が全部ある（本人が npm run make-icons を打ったあと）。大きさが決まりのとおり', () => {
    for (const { file, size } of PNGS) {
      const full = path.join(dir, file);
      expect(fs.existsSync(full)).toBe(true);
      const head = fs.readFileSync(full).subarray(0, 24);
      expect(head.subarray(1, 4).toString('ascii')).toBe('PNG');
      expect(head.readUInt32BE(16)).toBe(size);
      expect(head.readUInt32BE(20)).toBe(size);
    }
  });
});
