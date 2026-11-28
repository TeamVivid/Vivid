#!/bin/sh
set -e
cd "$(dirname "$0")"
swfmill xml2swf lib.xml lib.swf
cp lib.swf player.swf
STD=""
[ -n "$MTASC_STD" ] && STD="-cp $MTASC_STD/std8 -cp $MTASC_STD"
mtasc -version 8 -cp src $STD -swf player.swf -main src/Player.as
echo "OK -> player.swf"
