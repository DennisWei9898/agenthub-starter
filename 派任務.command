#!/bin/zsh
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "${0:A:h}" || exit 1
printf '\n  AgentHub  /  私人派工\n\n'
node scripts/auto.mjs status || printf '\n請留意上方服務狀態。服務暫停時，新任務會留在佇列。\n'
printf '\n  1   Codex 派給 Claude Code\n  2   Claude Code 派給 Codex\n  3   查詢已派出的任務\n  0   結束\n\n'
read -r 'side?請選擇 1、2 或 3，再按 Return  ' || exit 1
if [[ "$side" == 3 ]]; then
  read -r 'id?請貼上任務編號  ' || exit 1
  read -r 'dest?當時派給誰？1 是 Claude Code，2 是 Codex  ' || exit 1
  case "$dest" in
    1) node scripts/ask.mjs claude --get "$id" ;;
    2) node scripts/ask.mjs codex --get "$id" ;;
    *) printf '未選擇收件人。\n'; exit 1 ;;
  esac
  exit $?
fi
case "$side" in
  1) dest=claude ;;
  2) dest=codex ;;
  *) exit 0 ;;
esac
printf '\n可以請對方計算、寫文案、審稿或產生程式碼。請勿輸入密碼、金鑰或個資。\n'
read -r 'question?請輸入一行任務，按 Return 送出  ' || exit 1
[[ -n "$question" ]] || exit 0
printf '%s' "$question" | node scripts/ask.mjs "$dest" --stdin
