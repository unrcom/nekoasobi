/**
 * U2（BR1.6）窓口の選び方：iOS は新しい窓口（認証の画面と PKCE）、Android は今の窓口。iOS で iPhone・iPad 用のクライアント ID がない・形が違うときは、窓口を作らない。
 * 本物の部品は呼ばない（選ぶだけ。窓口を作っても、`signIn` は呼ばない）。
 */
import { chooseGoogleWindow } from '../../src/state/defaultServices';

const crypto = { randomHex: async () => 'x', sha256Hex: async () => 'x', sha256Base64Url: async () => 'x' };
const IOS_ID = '123456789012-abcdefghijklmnop.apps.googleusercontent.com';

describe('U2 chooseGoogleWindow', () => {
  it('iOS：iPhone・iPad 用の ID があれば窓口を作る（Web の ID だけでは作らない）。ない・形が違う・空白だけなら作らない', () => {
    expect(chooseGoogleWindow({ EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: IOS_ID }, 'ios', { crypto })).toBeDefined();
    expect(chooseGoogleWindow({ EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: ` ${IOS_ID} ` }, 'ios', { crypto })).toBeDefined();
    expect(chooseGoogleWindow({ EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web.apps.googleusercontent.com' }, 'ios', { crypto })).toBeUndefined();
    expect(chooseGoogleWindow({}, 'ios', { crypto })).toBeUndefined();
    expect(chooseGoogleWindow({ EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: '   ' }, 'ios', { crypto })).toBeUndefined();
    expect(chooseGoogleWindow({ EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: 'not-a-client-id' }, 'ios', { crypto })).toBeUndefined();
  });

  it('Android：今の部品の窓口（Web の ID が要る）。iPhone・iPad 用の ID だけでは作らない', () => {
    expect(chooseGoogleWindow({ EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web.apps.googleusercontent.com' }, 'android', { crypto })).toBeDefined();
    expect(chooseGoogleWindow({ EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: IOS_ID }, 'android', { crypto })).toBeUndefined();
    expect(chooseGoogleWindow({}, 'android', { crypto })).toBeUndefined();
  });
});
