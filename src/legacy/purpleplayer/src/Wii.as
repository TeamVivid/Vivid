/*
 * PurplePlayerFlash - A free and open source videoplayer written in AS2 and the flash version of PurplePlayer
 * Copyright (C) 2026 TheErrorExe, All rights reserved.
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.

 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

class Wii {
	static function detect(playerRef:Object):Void {
		playerRef.isWiiPlatform = false;
		playerRef.wiiSystem = null;

		try {
			if (_global.my != undefined && _global.my.extensions != undefined && _global.my.extensions.WiiSystem != undefined) {
				playerRef.wiiSystem = _global.my.extensions.WiiSystem;
				if (Boolean(playerRef.wiiSystem.isWii())) playerRef.isWiiPlatform = true;
			}
		} catch (e) {}

		try {
			var cos:String = String(playerRef.fv("cos")).toLowerCase();
			if (cos == "vodf" || cos == "wii") playerRef.isWiiPlatform = true;
		} catch (e1) {}

		try {
			var ver:String = String(System.capabilities.version).toLowerCase();
			var os:String = String(System.capabilities.os).toLowerCase();
			if (ver.indexOf("wii") == 0 || os.indexOf("wii") >= 0) playerRef.isWiiPlatform = true;
		} catch (e2) {}

		playerRef.supportsFlashH264 = false;
		if (!playerRef.isWiiPlatform) {
			try {
				var v:String = System.capabilities.version;
				var parts:Array = v.split(" ")[1].split(",");
				var maj:Number = Number(parts[0]);
				var min:Number = Number(parts[1]);
				var build:Number = Number(parts[2]);
				if (maj > 9 || (maj == 9 && (min > 0 || build >= 115))) playerRef.supportsFlashH264 = true;
			} catch (e3) {}
		}

		if (playerRef.isWiiPlatform) playerRef.FONT = "_sans";
	}

	static function canNative(playerRef:Object):Boolean {
		if (!playerRef.isWiiPlatform) return false;
		try {
			return (typeof(playerRef.vid.play) == "function"
				&& typeof(playerRef.vid.seek) == "function"
				&& typeof(playerRef.vid.totalTime) == "function");
		} catch (e) {}
		return false;
	}

	static function startPlayback(url:String, playerRef:Object):Void {
		var ok:Boolean = false;
		try {
			if (playerRef.nativeVideo) {
				try { playerRef.ns.close(); } catch (e0) {}
				playerRef.usingWiiVideo = true;
				playerRef.curUrl = playerRef.resolvePath(url);
				playerRef.hasPlayed = true;
				playerRef.buffering = true;
				playerRef.msg._visible = false;
				playerRef.vid.onStatus = function(evt:Object):Void { Wii.onStatus(evt, playerRef); };
				playerRef.vid.play(playerRef.curUrl);
				ok = true;
			}
		} catch (e) {}
		if (!ok) {
			playerRef.usingWiiVideo = false;
			playerRef.startDirectPlayback(playerRef.resolvePath(url));
		}
	}

	static function onStatus(evt:Object, playerRef:Object):Void {
		if (evt.level == 0) {
			playerRef.showError(String(evt.code));
			return;
		}
		switch (evt.code) {
			case "metadataReady":
				playerRef.buffering = false;
				try { playerRef.duration = Number(playerRef.vid.totalTime()) / 1000; } catch (e) {}
				playerRef.layout();
				playerRef.applyPendingState();
				playerRef.fireEvent("loadedmetadata");
				break;
			case "loading":
			case "buffering":
				playerRef.buffering = true;
				break;
			case "loaded":
			case "buffered":
			case "playing":
			case "resume":
				playerRef.buffering = false;
				break;
			case "complete":
			case "stop":
				playerRef.onEnd();
				break;
		}
	}
}
