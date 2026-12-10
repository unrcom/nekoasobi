/**
 * Android の表示の名前（ホーム画面の名前）を書く設定の部品（U10。FR12.1。Q-E の ①）。
 *
 * `expo.name` を `nekoasobi` のままにすると（日本語にすると iOS のフォルダの名前が `app` になるため）、
 * Android の `app_name` も `nekoasobi` になる。この部品が、`app_name` を `label` の値で置きかえる。
 * 使い方：`["./plugins/withAndroidAppLabel", { "label": "ネコあそび" }]`
 */

/**
 * Android の文字列の決まり（`'` と `"` は、`\` で逃がす）だけを書く。`&`・`<`・`>` は、expo が strings.xml を書くときの
 * XML の書き出し（xml2js）が逃がすので、ここでは触らない（二重に逃がさない）。
 */
function escapeXml(text) {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/'/g, "\\'");
}

/**
 * strings.xml（expo が読んだ形：`{ resources: { string: [{ $: { name }, _: 値 }] } }`）の `app_name` を、`label` にする。
 * ほかの項目は変えない。`label` がない・空のときは、黙って通さず、失敗する。
 */
function applyAppLabel(strings, label) {
  if (typeof label !== 'string' || label.trim() === '') {
    throw new Error('withAndroidAppLabel: label がない、または空');
  }
  const out = strings && strings.resources ? strings : { resources: {} };
  const list = Array.isArray(out.resources.string) ? out.resources.string : [];
  const value = escapeXml(label);
  const item = list.find((s) => s && s.$ && s.$.name === 'app_name');
  if (item) {
    item._ = value;
  } else {
    list.push({ $: { name: 'app_name' }, _: value });
  }
  out.resources.string = list;
  return out;
}

function withAndroidAppLabel(config, props) {
  const { withStringsXml } = require('expo/config-plugins');
  const label = props && props.label;
  if (typeof label !== 'string' || label.trim() === '') {
    throw new Error('withAndroidAppLabel: app.json の plugins で、label を渡す');
  }
  return withStringsXml(config, (cfg) => {
    cfg.modResults = applyAppLabel(cfg.modResults, label);
    return cfg;
  });
}

module.exports = withAndroidAppLabel;
module.exports.applyAppLabel = applyAppLabel;
