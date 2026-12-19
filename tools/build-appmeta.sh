#!/usr/bin/env sh
set -eu
ROOT=$(CDPATH='' cd "$(dirname "$0")/.." && pwd)
SDK=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/d/AndroidSDK}}
API=${ANDROID_API:-36}
BUILD_TOOLS=${ANDROID_BUILD_TOOLS:-36.0.0}
ANDROID_JAR=$SDK/platforms/android-$API/android.jar
D8_JAR=$SDK/build-tools/$BUILD_TOOLS/lib/d8.jar
JAVA=${JAVA:-$(command -v java.exe || command -v java || true)}
JAVAC=${JAVAC:-$(command -v javac.exe || command -v javac || true)}
[ -n "$JAVA" ] || { printf '%s\n' 'JDK java is required' >&2; exit 1; }
[ -n "$JAVAC" ] || { printf '%s\n' 'JDK javac is required' >&2; exit 1; }
[ -f "$ANDROID_JAR" ] || { printf 'Android API jar not found: %s\n' "$ANDROID_JAR" >&2; exit 1; }
[ -f "$D8_JAR" ] || { printf 'D8 jar not found: %s\n' "$D8_JAR" >&2; exit 1; }
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT HUP INT TERM
mkdir -p "$TMP/classes" "$TMP/dex"
"$JAVAC" -source 8 -target 8 -encoding UTF-8 -classpath "$ANDROID_JAR" -d "$TMP/classes" "$ROOT/tools/android/MfwAppMetadata.java"
"$JAVA" -cp "$D8_JAR" com.android.tools.r8.D8 --min-api 26 --lib "$ANDROID_JAR" --output "$TMP/dex" "$TMP/classes/com/mfw/appmeta/MfwAppMetadata.class"
[ -s "$TMP/dex/classes.dex" ] || { printf '%s\n' 'D8 did not produce classes.dex' >&2; exit 1; }
cp "$TMP/dex/classes.dex" "$ROOT/bin/appmeta.dex"
printf 'Built %s (%s bytes)\n' "$ROOT/bin/appmeta.dex" "$(wc -c <"$ROOT/bin/appmeta.dex" | tr -d ' ')"
