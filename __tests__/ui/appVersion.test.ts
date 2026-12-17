import * as fs from 'fs';
import * as path from 'path';

import { formatAppVersion } from '../../src/ui/appVersion';

/** 本物の app.json の expo の部分（U5：版 1.0.0・ビルド番号 49 の表示を、本物の値で見る） */
function realExpo() {
  return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../app.json'), 'utf8')).expo;
}

describe('アプリの版とビルド番号の表示', () => {
  const config = { version: '0.1.0', ios: { buildNumber: '2' }, android: { versionCode: 3 } };

  it('shows the version and the iOS build number on iOS', () => {
    expect(formatAppVersion(config, 'ios')).toBe('v0.1.0 (2)');
  });

  it('shows the Android version code on Android', () => {
    expect(formatAppVersion(config, 'android')).toBe('v0.1.0 (3)');
  });

  it('shows only the version when there is no build number', () => {
    expect(formatAppVersion({ version: '0.1.0' }, 'ios')).toBe('v0.1.0');
    expect(formatAppVersion(config, 'web')).toBe('v0.1.0');
  });

  it('does not crash without a config', () => {
    expect(formatAppVersion(null, 'ios')).toBe('v?');
  });

  it('本物の app.json から作った表示は、iOS も Android も v1.0.0 (49)（U5。FR10.5・FR11.1）', () => {
    const expo = realExpo();
    expect(formatAppVersion(expo, 'ios')).toBe('v1.0.0 (49)');
    expect(formatAppVersion(expo, 'android')).toBe('v1.0.0 (49)');
  });

  it('本物の app.json の表示は、診断なしの配る版では「診断」が付かない', () => {
    expect(formatAppVersion(realExpo(), 'ios', false)).not.toContain('診断');
  });

  it('向きの診断が入っているビルドだけ、文字の終わりに「診断」が付く（配る版には付かない）', () => {
    expect(formatAppVersion(config, 'ios', true)).toBe('v0.1.0 (2) 診断');
    expect(formatAppVersion(config, 'ios', false)).toBe('v0.1.0 (2)');
    expect(formatAppVersion(config, 'ios')).toBe('v0.1.0 (2)');
  });
});
