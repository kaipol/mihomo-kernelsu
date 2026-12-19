#!/system/bin/sh
M=${0%/*}
[ "$M" != "$0" ] || M=$(pwd)
M=$(cd "$M" && pwd) || exit 1
/system/bin/sh "$M/script/runtime.sh" stop
# No data is installed outside the module directory. The manager removes it.
