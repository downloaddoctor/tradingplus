#!/usr/bin/env bash
# Trading+ one-click launcher for macOS and Linux. When tradingplus-proxy.cjs is already next to this file and Node 20+
# runs it, it is started at once. Otherwise it finds Node 20+, installs a private copy in ./node-runtime when missing
# (no sudo), downloads tradingplus-proxy.cjs from the site, then runs it.
cd "$(dirname "$0")" || exit 1

# colours only on a real terminal
if [ -t 1 ]; then
  CY=$'\033[36m' GR=$'\033[32m' YE=$'\033[33m' RD=$'\033[31m' DM=$'\033[90m' R=$'\033[0m'
else
  CY='' GR='' YE='' RD='' DM='' R=''
fi
head_() { printf '\n%s[ %s ]%s\n' "$CY" "$1" "$R"; }
say_ok() { printf '%s[OK]%s %s\n' "$GR" "$R" "$1"; }
say_info() { printf '%s[INFO]%s %s\n' "$YE" "$R" "$1"; }
say_warn() { printf '%s[WARN]%s %s\n' "$YE" "$R" "$1"; }

# tells the server the launcher already showed the logo and the start header
export TRADINGPLUS_LAUNCHER=1
printf '\n%s' "$CY"
cat <<'LOGO'
+-----------------+
| T R A D I N G + |
+-----------------+
LOGO
printf '%s  %slocal charts server%s\n' "$R" "$DM" "$R"
head_ 'Setup - toolchain'

have_node() {
  command -v node >/dev/null 2>&1 && node -e 'process.exit(+process.versions.node.split(".")[0]>=20?0:1)'
}
fail() {
  printf '%s[FAIL]%s %s\n' "$RD" "$R" "$1"
  read -r -p 'Press Enter to close...' _
  exit 1
}
run_proxy() {
  # the proxy opens the browser itself (port 24730, or 24731 when taken)
  # the device sync hub is a second file next to the proxy; without it the proxy still runs, only sync is off
  [ -f sync-hub.cjs ] || node -e "fetch(process.env.TRADINGPLUS_SITE+'sync-hub.cjs').then(r=>r.ok?r.text():Promise.reject()).then(t=>{if(t.trimStart().startsWith('<'))throw 0;require('fs').writeFileSync('sync-hub.cjs',t)}).catch(()=>{})"
  head_ 'Start - node tradingplus-proxy.cjs'
  node tradingplus-proxy.cjs "$@"
  echo
  say_warn 'Trading+ stopped. Run this file again to start it.'
  read -r -p 'Press Enter to close...' _
  exit 0
}

PATH="$PWD/node-runtime/bin:$PATH"
export TRADINGPLUS_SITE='__SITE__'
# Termux (Android): Node comes from pkg, the private glibc build cannot run there
if [ -n "$PREFIX" ] && [ -x "$PREFIX/bin/pkg" ]; then
  have_node || { say_info 'Installing Node.js with pkg...'; pkg install -y nodejs || fail 'pkg install nodejs failed. Run: pkg update, then try again.'; }
  # Android has no xdg-open: open the browser from here once the proxy is up
  (sleep 4; termux-open-url http://localhost:24730 >/dev/null 2>&1) &
fi
# a leftover file that is not the proxy script (such as an HTML page) is removed and downloaded again
if [ -f tradingplus-proxy.cjs ] && ! grep -q 'Trading+ offline server' tradingplus-proxy.cjs; then
  rm -f tradingplus-proxy.cjs
fi
# proxy present: run it right away when a usable Node is on the PATH
if [ -f tradingplus-proxy.cjs ] && have_node; then
  say_ok 'Toolchain ready'
  run_proxy "$@"
fi

if ! have_node; then
  say_info 'Node.js 20+ not found. Downloading a private copy (no sudo needed). This can take a minute...'
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail 'Unsupported system. Install Node 20+ from https://nodejs.org and run this file again.' ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) fail 'Unsupported CPU. Install Node 20+ from https://nodejs.org and run this file again.' ;;
  esac
  command -v curl >/dev/null 2>&1 || fail 'curl is required to download Node.js.'
  base=https://nodejs.org/dist/latest-v22.x
  file=$(curl -fsSL "$base/SHASUMS256.txt" | grep -o "node-v[0-9.]*-$os-$arch\.tar\.gz" | head -1)
  [ -n "$file" ] || fail 'Could not find a Node.js download. Check your internet connection.'
  tmp=$(mktemp -d)
  rm -rf node-runtime
  mkdir -p node-runtime
  if curl -fSL "$base/$file" -o "$tmp/node.tgz" && tar -xzf "$tmp/node.tgz" -C node-runtime --strip-components=1; then
    rm -rf "$tmp"
  else
    rm -rf "$tmp" node-runtime
    fail 'Node.js download failed.'
  fi
fi
have_node || fail 'Node.js could not be started. Install Node 20+ from https://nodejs.org and run this file again.'
say_ok 'Toolchain ready'
if [ ! -f tradingplus-proxy.cjs ]; then
  head_ 'Setup - proxy'
  say_info "Downloading the proxy from $TRADINGPLUS_SITE"
  node -e "fetch(process.env.TRADINGPLUS_SITE+'tradingplus-proxy.cjs').then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text()}).then(t=>{if(t.trimStart().startsWith('<')||!t.includes('Trading+ offline server'))throw new Error('the site did not serve the proxy file');require('fs').writeFileSync('tradingplus-proxy.cjs',t)}).catch(e=>{console.error(e.message);process.exit(1)})" || fail 'Could not download tradingplus-proxy.cjs. Check your internet connection and run this file again.'
  say_ok 'Proxy file ready'
fi
run_proxy "$@"
