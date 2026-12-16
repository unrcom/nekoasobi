#!/bin/bash
# pre-push の本体（U4。FR10.1〜FR10.4・NFR4.1〜NFR4.3・NFR1.4・NFR1.5）。送る直前に、7 つの確かめを順に走らせ、1 つでも通らなければ、送らない（終わりの番号 1）。
#
#   ① 型の検査（アプリ）  ② Jest（アプリ）  ③ check-*.mjs の 4 本  ④ configCheck  ⑤ サーバーの試験と型  ⑥ 手元の SQL の確かめ  ⑦ 守る場所の差分
#
# 入り方：リポジトリの `.git/hooks/pre-push`（本人が 1 行で作る。docs/release/pre-push.md）が、`bash` でこのファイルを呼ぶ（実行の印は要らない）。
#   標準入力に、「<局所の ref> <局所の sha> <送り先の ref> <送り先の sha>」の行が来る。これを先に全部読んで控え、⑦ だけが使う。①〜⑥ は、標準入力を空にして走らせる。
#   ①〜⑥ は、作業中のファイルの形を見る（送るコミットと同じとは限らない）。⑦ だけが、送るコミットを見る。
#
# - 1 つが失敗しても、残りを走らせる。最後に、通った物・失敗した物・走らせられなかった物・見張りの外の一覧を出す。
# - 道具（node・npm・docker）が見つからない確かめ、Docker・箱が起きていない ⑥ は、「走らせられなかった」と書く（失敗とは別の文）。どちらも、終わりの番号は 1。
# - 失敗した確かめだけ、その出力の終わりの 40 行を出す。鍵の形（`checkSecrets` と同じ 4 つの形。下の secret_re）に当たる行は、「（値は伏せました）」に置き換える。
#   ⑦ は、短い知らせ（見張りの外・rive/ の知らせなど）を毎回見せるので、通っても出す（同じ伏せ方を通す）。
# - `.env` は読まない。鍵・パスワード・あて先は、このファイルに書かない。
# - 先頭で、`git rev-parse --local-env-vars` に出る環境変数を、すべて外す（pre-push の中では、これらが渡されることがあり、別のリポジトリを見るおそれがあるため。
#   一覧は、git から読む。書き写さない）。外したあと、cwd から本物のリポジトリを見つけ直す。
# - 試験のための差し込み：環境変数 PREPUSH_TEST_CMD_1〜7 に命令を入れると、①〜⑦ の命令を、その命令（`bash -c` で動く文）に替える。本番では使わない（既定の命令のまま）。
#   ⑦ の命令は、送るコミットの sha を、引数（"$@"）で受ける。
# bash 3.2（macOS の標準）で動く書き方にする（連想配列・`mapfile`・`${var,,}` を使わない）。作業用のファイルは作らない。

set -f # 道の展開（* など）をしない

# --- 局所の環境変数を外す（1.4 の (a)） ---
if ! command -v git >/dev/null 2>&1; then
  echo "pre-push：git が見つからない。確かめを走らせられないので、送らない" >&2
  exit 1
fi
local_env_names="$(git rev-parse --local-env-vars)" || {
  echo "pre-push：git rev-parse --local-env-vars を読めない。送らない" >&2
  exit 1
}
for name in $local_env_names; do
  unset "$name"
done

# --- 標準入力の行を、全部読んで控える（⑦ だけが使う）。端末から手で動かしたときは、読まない ---
stdin_lines=""
if [ ! -t 0 ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$line" ] && stdin_lines="${stdin_lines}${line}"$'\n'
  done
fi

is_sha() {
  case "$1" in
    *[!0-9a-f]*|'') return 1 ;;
  esac
  [ "${#1}" -eq 40 ] || [ "${#1}" -eq 64 ]
}

push_shas=""
stdin_bad=0
rest="$stdin_lines"
while [ -n "$rest" ]; do
  line="${rest%%$'\n'*}"
  rest="${rest#*$'\n'}"
  [ -z "$line" ] && continue
  set -- $line
  if [ "$#" -ne 4 ] || ! is_sha "$2"; then
    stdin_bad=$((stdin_bad + 1))
    continue
  fi
  push_shas="${push_shas} $2"
done

# --- アプリのフォルダ（この本体の置き場所の 1 つ上）。cd する前に決める（相対の道で呼ばれても、ずれない） ---
app_abs="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." 2>/dev/null && pwd -P)"

# --- 本物のリポジトリを、cwd から見つけ直す ---
top="$(git rev-parse --show-toplevel 2>/dev/null)"
if [ -z "$top" ] || ! cd "$top"; then
  echo "pre-push：リポジトリのいちばん上を見つけられない。送らない" >&2
  exit 1
fi

# アプリのフォルダを、いちばん上から見た道にする（置き場所から決める。名前を直した版でも、書き直さない）。いちばん上の外にあれば、そのまま（絶対の道）。
top_abs="$(pwd -P)"
export PREPUSH_APP="${app_abs#"$top_abs"/}"

# 鍵の形（NFR1.4）。このファイル自身に、鍵の形の文字が出ないよう、2 つに分けて書く。
secret_re='service''_role|sb''_secret_|PRIVATE KEY|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+'

# 出力の終わりの 40 行を、字下げして出す。鍵の形に当たる行は、置き換える。
# 複数行の鍵（始まりの行から終わりの行まで。終わりがなければ、出力の終わりまで）は、全部を置き換える。
# 出力の全部に伏せをかけてから、終わりの 40 行を取る（始まりの行が 40 行より前にあっても、本文の行が出ない）。
key_begin_re='BEGIN [A-Z ]*PRIVATE KEY'
key_end_re='END [A-Z ]*PRIVATE KEY'
print_masked_tail() {
  printf '%s\n' "$1" | {
    in_key=0
    while IFS= read -r l; do
      if [ "$in_key" -eq 1 ]; then
        echo "      （値は伏せました）"
        if [[ $l =~ $key_end_re ]]; then in_key=0; fi
      elif [[ $l =~ $key_begin_re ]]; then
        echo "      （値は伏せました）"
        if [[ ! $l =~ $key_end_re ]]; then in_key=1; fi
      elif [[ $l =~ $secret_re ]]; then
        echo "      （値は伏せました）"
      else
        echo "      $l"
      fi
    done
  } | tail -n 40
}

# --- 結果の控え ---
summary=""
exit_code=0
total_start=$SECONDS

# finish <名前> <結果> <始めた秒> <言葉>
finish() {
  local name="$1" status="$2" started="$3" detail="$4" took
  took=$((SECONDS - started))
  summary="${summary}  ${name} … ${status}${detail:+（${detail}）}（${took} 秒）"$'\n'
  echo "   → ${status}${detail:+（${detail}）}（${took} 秒）"
  case "$status" in
    通った|見張りの外) ;;
    *) exit_code=1 ;;
  esac
}

# run_check <名前> <必要な道具> <命令> [引数…]：命令は `bash -c` で、標準入力を空にして動かす。
run_check() {
  local name="$1" tool="$2" cmd="$3" started out rc
  shift 3
  started=$SECONDS
  echo "== ${name}"
  if ! command -v "$tool" >/dev/null 2>&1; then
    finish "$name" "走らせられなかった" "$started" "道具が見つからない：${tool}"
    return
  fi
  out="$("$BASH" -c "$cmd" prepush "$@" </dev/null 2>&1)"
  rc=$?
  if [ "$rc" -eq 0 ]; then
    finish "$name" "通った" "$started" ""
  else
    finish "$name" "失敗" "$started" "終わりの番号 ${rc}"
    echo "    出力の終わりの 40 行："
    print_masked_tail "$out"
  fi
}

# 既定の命令（本番）。試験は、PREPUSH_TEST_CMD_1〜7 で替える。
default1='npm --prefix "$PREPUSH_APP" run typecheck'
default2='npm --prefix "$PREPUSH_APP" test'
default3='cd "$PREPUSH_APP" && rc=0; for s in check-app-names check-no-measure check-no-probe check-no-temp-danger; do node "scripts/$s.mjs" || rc=1; done; exit $rc'
default4='node "$PREPUSH_APP/scripts/run-config-check.mjs"'
default5='rc=0; npm --prefix supabase test || rc=1; npm --prefix supabase run typecheck || rc=1; exit $rc'
default7='node "$PREPUSH_APP/scripts/check-guarded-paths.mjs" "$@"'
cmd1="${PREPUSH_TEST_CMD_1:-$default1}"
cmd2="${PREPUSH_TEST_CMD_2:-$default2}"
cmd3="${PREPUSH_TEST_CMD_3:-$default3}"
cmd4="${PREPUSH_TEST_CMD_4:-$default4}"
cmd5="${PREPUSH_TEST_CMD_5:-$default5}"
cmd6="${PREPUSH_TEST_CMD_6:-bash supabase/checks/local/run.sh}"
cmd7="${PREPUSH_TEST_CMD_7:-$default7}"

container="${U5_LOCAL_PG_CONTAINER:-u5-local-pg}"
export U5_LOCAL_PG_CONTAINER="$container"

# 差し替え中の確かめは、確かめの行とまとめの行に、画面で分かるように出す（本番の確かめと取り違えない。判定は変えない）。
override_tag() {
  local var="PREPUSH_TEST_CMD_$1"
  if [ -n "${!var:-}" ]; then
    printf ' ［差し替え中（%s）］' "$var"
  fi
}

run_check "① 型の検査（アプリ）$(override_tag 1)" npm "$cmd1"
run_check "② Jest（アプリ）$(override_tag 2)" npm "$cmd2"
run_check "③ check-*.mjs の 4 本$(override_tag 3)" node "$cmd3"
run_check "④ configCheck（版・秘密・名前・Android の設定）$(override_tag 4)" node "$cmd4"
run_check "⑤ サーバーの試験と型$(override_tag 5)" npm "$cmd5"

# ⑥：先に、Docker と箱が動いているかを、別に見る（run.sh は、つながらないときも移しの失敗のときも、同じ終わりの番号 2 を返すため）。
name6="⑥ 手元の SQL の確かめ$(override_tag 6)"
if ! command -v docker >/dev/null 2>&1; then
  echo "== ${name6}"
  finish "$name6" "走らせられなかった" "$SECONDS" "道具が見つからない：docker"
elif ! docker info >/dev/null 2>&1 </dev/null; then
  echo "== ${name6}"
  finish "$name6" "走らせられなかった" "$SECONDS" "Docker が起きていない"
elif [ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null </dev/null)" != "true" ]; then
  echo "== ${name6}"
  finish "$name6" "走らせられなかった" "$SECONDS" "Docker の箱 ${container} が動いていない"
else
  run_check "$name6" docker "$cmd6"
fi

# ⑦：送るコミットを見る。標準入力の行が読めない形なら、走らせずに、失敗にする。
name7="⑦ 守る場所の差分$(override_tag 7)"
started=$SECONDS
echo "== ${name7}"
if [ "$stdin_bad" -gt 0 ]; then
  finish "$name7" "失敗" "$started" "標準入力の行が読めない形（${stdin_bad} 行）。送る物が分からないので、見張れない"
elif ! command -v node >/dev/null 2>&1; then
  finish "$name7" "走らせられなかった" "$started" "道具が見つからない：node"
else
  # shellcheck disable=SC2086
  out7="$("$BASH" -c "$cmd7" prepush $push_shas </dev/null 2>&1)"
  rc7=$?
  print_masked_tail "$out7"
  if [ "$rc7" -ne 0 ]; then
    finish "$name7" "失敗" "$started" "終わりの番号 ${rc7}"
  else
    case "$(printf '%s\n' "$out7" | tail -n 1)" in
      '結果：見張りの外') finish "$name7" "見張りの外" "$started" "" ;;
      '結果：送る物がない') finish "$name7" "通った" "$started" "送る物がない" ;;
      *) finish "$name7" "通った" "$started" "" ;;
    esac
  fi
fi

# --- まとめ ---
echo
echo "== まとめ"
printf '%s' "$summary"
total=$((SECONDS - total_start))
if [ "$exit_code" -eq 0 ]; then
  echo "pre-push：全部の確かめを通った（${total} 秒）。送れる"
else
  echo "pre-push：通らない確かめがある（${total} 秒）。送らない。上の「失敗」「走らせられなかった」を見る（飛ばすなら git push --no-verify）"
fi
exit "$exit_code"
