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

import flash.external.ExternalInterface;

class PlayerHost {
	static function setupAPI():Void {
		if (!Player.apiMode) return;
		try {
			if (!ExternalInterface.available) return;
			ExternalInterface.addCallback("play", null, function():Void {
				Player.playing = true; Player.started = true; Player.ended = false;
				Player.setPauseState(false); Player.updatePlayIcon(); Player.fireEvent("play");
			});
			ExternalInterface.addCallback("pause", null, function():Void {
				Player.playing = false; Player.setPauseState(true); Player.updatePlayIcon(); Player.fireEvent("pause");
			});
			ExternalInterface.addCallback("togglePlay", null, function():Void { Player.togglePlay(); });
			ExternalInterface.addCallback("seekTo", null, function(s:Number):Void { Player.doSeek(s); });
			ExternalInterface.addCallback("setVolume", null, function(v:Number):Void {
				Player.volume = Math.max(0, Math.min(1, v)); Player.muted = false; Player.applyVol();
			});
			ExternalInterface.addCallback("setMuted", null, function(m:Boolean):Void { Player.muted = m; Player.applyVol(); });
			ExternalInterface.addCallback("getDuration", null, function():Number { return Player.duration; });
			ExternalInterface.addCallback("getCurrentTime", null, function():Number { return Player.curTime(); });
			ExternalInterface.addCallback("isPlaying", null, function():Boolean { return Player.playing; });
			ExternalInterface.addCallback("setLoop", null, function(l:Boolean):Void { Player.loopOn = l; Player.rebuildMenu(); });
			ExternalInterface.addCallback("setFullscreen", null, function(f:Boolean):Void {
				Stage["displayState"] = f ? "fullScreen" : "normal"; Player.checkFS();
			});
			ExternalInterface.addCallback("getQualities", null, function():String {
				var out:Array = [];
				for (var i:Number = 0; i < Player.renditions.length; i++) out.push(Player.renditions[i].id + ":" + Player.renditions[i].label);
				return out.join(",");
			});
			ExternalInterface.addCallback("setQuality", null, function(id:String):Void {
				for (var i:Number = 0; i < Player.renditions.length; i++) {
					if (Player.renditions[i].id == id) { Player.switchToRendition(Player.renditions[i]); break; }
				}
			});
			ExternalInterface.addCallback("getSubtitles", null, function():String {
				var out:Array = [];
				for (var i:Number = 0; i < Player.subtitleTracks.length; i++) out.push(i + ":" + Player.subtitleTracks[i].label);
				return out.join(",");
			});
			ExternalInterface.addCallback("setSubtitle", null, function(idx:Number):Void {
				if (idx < 0) {
					Player.curSubtitleIdx = -1; Player.subCues = [];
				} else {
					Player.selectSubtitle(idx);
				}
				Player.rebuildMenu();
			});
		} catch (e) {}
	}

	static function hostCb(name:String, fn:Function):Void {
		var h = Player.host;
		h[name] = function() { return fn.apply(Player, arguments); };
		h.addCallback(name);
	}

	static function setupHostAPI():Void {
		if (Player.host == undefined) return;
		Player.hostReady = true;
		hostCb("addEventListener", PlayerHost.hostAddListener);
		hostCb("loadVideoById", PlayerHost.hostLoadById);
		hostCb("cueVideoById", PlayerHost.hostCueById);
		hostCb("loadVideoByUrl", PlayerHost.hostLoadByUrl);
		hostCb("cueVideoByUrl", PlayerHost.hostCueByUrl);
		hostCb("playVideo", PlayerHost.hostPlay);
		hostCb("pauseVideo", PlayerHost.hostPause);
		hostCb("stopVideo", PlayerHost.hostStop);
		hostCb("clearVideo", PlayerHost.hostClear);
		hostCb("seekTo", PlayerHost.hostSeek);
		hostCb("getCurrentTime", PlayerHost.hostCurTime);
		hostCb("getDuration", PlayerHost.hostDuration);
		hostCb("getPlayerState", Player.computeState);
		hostCb("getVideoLoadedFraction", Player.bytesLoadedFrac);
		hostCb("getVideoBytesLoaded", PlayerHost.hostBytesLoaded);
		hostCb("getVideoBytesTotal", PlayerHost.hostBytesTotal);
		hostCb("getVideoStartBytes", PlayerHost.hostZero);
		hostCb("setSize", PlayerHost.hostSetSize);
		hostCb("mute", PlayerHost.hostMute);
		hostCb("unMute", PlayerHost.hostUnMute);
		hostCb("isMuted", PlayerHost.hostIsMuted);
		hostCb("setVolume", PlayerHost.hostSetVolume);
		hostCb("getVolume", PlayerHost.hostGetVolume);

		var stubs:Array = ["setLogoVisible", "enableH264ForFlashLite", "setAutoPlay", "setAdsTimestamp", "setListId",
			"setFeature", "setAccessToken", "showWatermark", "forceFullscreen", "setExplicitVideoSize",
			"setPreloaderVisibility", "toggleSubtitles", "updateSubtitleConfig", "adSkip", "setAllowedFormats",
			"setThresholds", "setInvideoAdType", "setPlaybackQuality"];
		for (var si:Number = 0; si < stubs.length; si++) hostCb(stubs[si], Player.noop);
		Player.host.playerLoaded = true;
	}

	static function setHostControlled():Void {
		if (Player.hostControlled) return;
		Player.hostControlled = true;
		Player.noControls = true;
		Player.ui._visible = false;
		Player.bigPlay._visible = false;
		Player.menu._visible = false;
		Player.vidHit.onPress = null;
		Player.layout();
	}

	static function hostAddListener(evt:String, fn:Function):Void {
		Player.hostListeners.push({evt:evt, fn:fn});
		setHostControlled();
	}

	static function fireHost(evt:String, data):Void {
		for (var hi:Number = 0; hi < Player.hostListeners.length; hi++) {
			if (Player.hostListeners[hi].evt == evt) {
				try { Player.hostListeners[hi].fn(data); } catch (eh) {}
			}
		}
	}

	static function hostPathForId(id:String):String {
		var tpl:String = String(Player.fv("videobyid"));
		if (Player.fv("videobyid") != undefined && tpl != "") return tpl.split("{id}").join(id);
		return Player.videoPath;
	}

	static function hostLoad(path:String, start:Number, play:Boolean):Void {
		setHostControlled();
		Player.ended = false;
		Player.pendingSeek = isNaN(start) ? 0 : start;
		Player.pendingPlaying = play;
		Player.playing = play;
		Player.started = play;
		Player.duration = 0; Player.vidW = 0; Player.vidH = 0;
		Player.renditions = []; Player.curRendition = null;
		Player.lastHostState = -2;
		Player.beginPlayback(path);
		Player.updatePlayIcon();
	}

	static function hostLoadById(id, start):Void { hostLoad(hostPathForId(String(id)), Number(start), true); }
	static function hostCueById(id, start):Void { hostLoad(hostPathForId(String(id)), Number(start), false); }
	static function hostLoadByUrl(url, start):Void { hostLoad(String(url), Number(start), true); }
	static function hostCueByUrl(url, start):Void { hostLoad(String(url), Number(start), false); }

	static function hostPlay():Void {
		if (Player.ended && Player.isWiiPlatform && !Player.usingWiiVideo) { Player.restart(); return; }
		Player.playing = true; Player.started = true; Player.ended = false;
		Player.setPauseState(false); Player.updatePlayIcon(); Player.fireEvent("play");
	}
	static function hostPause():Void {
		Player.playing = false;
		Player.setPauseState(true); Player.updatePlayIcon(); Player.fireEvent("pause");
	}
	static function hostStop():Void {
		try { if (Player.usingWiiVideo) { Player.vid.stop(); } else { Player.ns.close(); } } catch (es) {}
		try { Player.vid.clear(); } catch (es2) {}
		Player.playing = false; Player.started = false; Player.ended = false; Player.hasPlayed = false; Player.buffering = false;
		Player.pendingSeek = NaN;
		Player.updatePlayIcon();
	}
	static function hostClear():Void { try { Player.vid.clear(); } catch (ec) {} }
	static function hostSeek(sec, ahead):Void { Player.doSeek(Number(sec)); }
	static function hostCurTime():Number { var t:Number = Player.curTime(); return isNaN(t) ? 0 : t; }
	static function hostDuration():Number { return isNaN(Player.duration) ? 0 : Player.duration; }
	static function hostBytesLoaded():Number {
		if (Player.usingWiiVideo) { try { return Number(Player.vid.bytesLoaded()); } catch (eb) {} return 0; }
		return Player.ns.bytesLoaded;
	}
	static function hostBytesTotal():Number {
		if (Player.usingWiiVideo) { try { return Number(Player.vid.bytesTotal()); } catch (eb2) {} return 0; }
		return Player.ns.bytesTotal;
	}
	static function hostZero():Number { return 0; }
	static function hostSetSize(w, h):Void {
		Player.hostW = Number(w); Player.hostH = Number(h);
		Player.layout();
	}
	static function hostMute():Void { Player.muted = true; Player.applyVol(); }
	static function hostUnMute():Void { Player.muted = false; Player.applyVol(); }
	static function hostIsMuted():Boolean { return Player.muted; }
	static function hostSetVolume(v):Void {
		Player.volume = Math.max(0, Math.min(1, Number(v) / 100));
		Player.muted = false; Player.applyVol();
	}
	static function hostGetVolume():Number { return Math.round((Player.muted ? 0 : Player.volume) * 100); }
}
