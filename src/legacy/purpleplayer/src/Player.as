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

class Player {
	static var C:Object = {bg:0x0E0818, bar:0x1A1030, hover:0x2E1F4D, accent:0x9B5DE5, accentL:0xC9A7FF,
		text:0xE9DDFF, dim:0x8C7AB0, track:0x3A2A5C, buf:0x56408A};
	static var BAR_H:Number = 44;
	static var VW:Number = 60;
	static var MW:Number = 180;
	static var MH:Number = 48;

	static var videoPath:String;
	static var autoplay:Boolean;
	static var loopOn:Boolean;
	static var volume:Number;
	static var playing:Boolean;
	static var seeking:Boolean = false;
	static var seekTime:Number = 0;
	static var duration:Number = 0;
	static var started:Boolean = false;
	static var ended:Boolean = false;
	static var muted:Boolean = false;
	static var isFS:Boolean = false;
	static var vidW:Number = 0;
	static var vidH:Number = 0;
	static var progW:Number = 200;
	static var noControls:Boolean = false;
	static var apiMode:Boolean = false;
	static var loopInterval:Number;
	static var ns:NetStream;
	static var snd:Sound;
	static var vid, bigPlay, vidHit, ui, menu, sndClip, msg;
	static var playBtn, volBtn, gearBtn, fsBtn, tCur, tRem, prog, vs;
	static var isWiiPlatform:Boolean = false;
	static var wiiSystem:Object = null;
	static var supportsFlashH264:Boolean = false;
	static var usingWiiVideo:Boolean = false;
	static var manifest:Object = null;
	static var renditions:Array = [];
	static var curRendition:Object = null;
	static var pendingSeek:Number = NaN;
	static var pendingPlaying:Boolean = false;
	static var chapters:Array = [];
	static var subtitleTracks:Array = [];
	static var curSubtitleIdx:Number = -1;
	static var subCues:Array = [];
	static var subClip;
	static var preview:Object = null;
	static var previewClip;

	static var base:MovieClip;
	static var host;
	static var hostReady:Boolean = false;
	static var hostControlled:Boolean = false;
	static var hostW:Number = 0;
	static var hostH:Number = 0;
	static var hostListeners:Array = [];
	static var lastHostState:Number = -2;
	static var waitInterval:Number;
	static var buffering:Boolean = false;
	static var hasPlayed:Boolean = false;
	static var curUrl:String = "";
	static var vidMc;
	static var nativeVideo:Boolean = false;
	static var wiiMaxKbps:Number = 700;
	static var FONT:String = "Verdana";
	static var startGate:Boolean = false;
	static var debugOn:Boolean = false;

	static function main(mc:MovieClip):Void {
		base = (mc != undefined) ? mc : _level0;
		base["_lockroot"] = true;
		base["onEnterFrame"] = function() {
			delete Player.base["onEnterFrame"];
			Player.init();
		};
	}

	static function fv(name:String) {
		var v = base[name];
		if (v == undefined || String(v) == "") v = host[name];
		return v;
	}
	static function sw():Number { return (hostW > 0) ? hostW : Stage.width; }
	static function sh():Number { return (hostH > 0) ? hostH : Stage.height; }
	static function noop():Void {}

	static function resolvePath(p:String):String {
		if (p == undefined) return "";
		while (p.charAt(0) == " ") p = p.substr(1);
		while (p.charAt(p.length - 1) == " ") p = p.substr(0, p.length - 1);
		var pre:String = "file://trusted/remote/";
		if (p.substr(0, pre.length) == pre) p = p.substr(pre.length);
		if (p.substr(0, 2) == "//") {
			var pr:String = base._url.split(":")[0];
			if (pr != "http" && pr != "https") pr = "http";
			p = pr + ":" + p;
		}
		return p;
	}

	static function trimStr(s:String):String {
		if (s == undefined) return "";
		while (s.length > 0 && (s.charAt(0) == " " || s.charAt(0) == "\t" || s.charAt(0) == "\n" || s.charAt(0) == "\r")) s = s.substr(1);
		while (s.length > 0 && (s.charAt(s.length - 1) == " " || s.charAt(s.length - 1) == "\t" || s.charAt(s.length - 1) == "\n" || s.charAt(s.length - 1) == "\r")) s = s.substr(0, s.length - 1);
		return s;
	}
	static function rr(mc, x:Number, y:Number, w:Number, h:Number, r:Number, col:Number, a:Number):Void {
		if (w <= 0) return;
		r = Math.min(r, Math.min(w / 2, h / 2));
		mc.beginFill(col, (a == undefined) ? 100 : a);
		mc.moveTo(x + r, y);
		mc.lineTo(x + w - r, y);
		mc.curveTo(x + w, y, x + w, y + r);
		mc.lineTo(x + w, y + h - r);
		mc.curveTo(x + w, y + h, x + w - r, y + h);
		mc.lineTo(x + r, y + h);
		mc.curveTo(x, y + h, x, y + h - r);
		mc.lineTo(x, y + r);
		mc.curveTo(x, y, x + r, y);
		mc.endFill();
	}
	static function circle(mc, x:Number, y:Number, r:Number):Void {
		var a:Number = r * 0.4142;
		var b:Number = r * 0.7071;
		mc.moveTo(x + r, y);
		mc.curveTo(x + r, y + a, x + b, y + b);
		mc.curveTo(x + a, y + r, x, y + r);
		mc.curveTo(x - a, y + r, x - b, y + b);
		mc.curveTo(x - r, y + a, x - r, y);
		mc.curveTo(x - r, y - a, x - b, y - b);
		mc.curveTo(x - a, y - r, x, y - r);
		mc.curveTo(x + a, y - r, x + b, y - b);
		mc.curveTo(x + r, y - a, x + r, y);
	}
	static function lbl(parent, name:String, depth:Number, x:Number, y:Number, w:Number, txt:String, size:Number, col:Number, align:String) {
		parent.createTextField(name, depth, x, y, w, size + 8);
		var t = parent[name];
		var f:TextFormat = new TextFormat();
		f.font = FONT; f.size = size; f.color = col; f.align = align;
		t.selectable = false;
		t.setNewTextFormat(f);
		t.text = txt;
		t.setTextFormat(f);
		return t;
	}
	static function fmt(s:Number):String {
		if (isNaN(s) || s < 0) s = 0;
		s = Math.floor(s);
		var h:Number = Math.floor(s / 3600);
		var m:Number = Math.floor((s % 3600) / 60);
		var sec:Number = s % 60;
		var ss:String = (sec < 10 ? "0" : "") + sec;
		if (h > 0) return h + ":" + (m < 10 ? "0" : "") + m + ":" + ss;
		return m + ":" + ss;
	}

	static function init():Void {
		Stage.scaleMode = "noScale";
		Stage.align = "TL";
		Stage.showMenu = false;

		host = base._parent;
		if (host == undefined || host.addCallback == undefined) host = undefined;

		var vp:String = String(fv("videopath"));
		videoPath = (fv("videopath") != undefined && vp != "") ? vp : "video.flv";
		autoplay = (String(fv("autoplay")) != "0" && String(fv("autoplay")) != "false");
		loopOn = (String(fv("loop")) == "1" || String(fv("loop")) == "true");
		noControls = (String(fv("nocontrols")) == "1" || String(fv("nocontrols")) == "true");
		apiMode = (String(fv("api")) == "1" || String(fv("api")) == "true");
		debugOn = (String(fv("debug")) == "1");
		volume = Number(fv("volume"));
		if (isNaN(volume)) volume = 0.8;
		volume = Math.max(0, Math.min(1, volume));
		playing = autoplay;
		started = autoplay;

		Wii.detect(Player);

		vidMc = base.attachMovie("VideoDisplay", "videoDisplay", 2);
		vid = vidMc.video;
		if (vid == undefined) { vidMc = undefined; vid = base["vid"]; }
		nativeVideo = Wii.canNative(Player);

		bigPlay = base.createEmptyMovieClip("bigPlay", 3);
		vidHit = base.createEmptyMovieClip("vidHit", 4);
		ui = base.createEmptyMovieClip("ui", 100);
		menu = base.createEmptyMovieClip("menu", 200);
		sndClip = base.createEmptyMovieClip("sndClip", 6);
		previewClip = base.createEmptyMovieClip("previewClip", 150);
		buildPreviewClip();

		if (fv("subtitles") != undefined && String(fv("subtitles")) != "" && String(fv("subtitles")) != "undefined") {
			subtitleTracks = [];
			var subTrack:Object = {};
			subTrack.lang = "en";
			subTrack.label = "Subtitles";
			subTrack.format = "";
			subTrack.url = String(fv("subtitles"));
			subTrack.isDefault = true;
			subTrack.cues = null;
			subtitleTracks.push(subTrack);
			selectSubtitle(0);
		}

		base.createTextField("msg", 5, 0, 0, 320, 70);
		msg = base["msg"];
		msg.selectable = false; msg.multiline = true; msg.wordWrap = true; msg._visible = false;
		var mf:TextFormat = new TextFormat();
		mf.font = FONT; mf.size = 12; mf.color = C.accentL; mf.align = "center";
		msg.setNewTextFormat(mf);

		buildSubtitleDisplay();

		bigPlay.beginFill(C.accent, 85); circle(bigPlay, 0, 0, 34); bigPlay.endFill();
		bigPlay.beginFill(0xFFFFFF);
		bigPlay.moveTo(-9, -15); bigPlay.lineTo(16, 0); bigPlay.lineTo(-9, 15); bigPlay.lineTo(-9, -15);
		bigPlay.endFill();

		var nc:NetConnection = new NetConnection();
		nc.connect(null);
		ns = new NetStream(nc);
		sndClip.attachAudio(ns);
		snd = new Sound(sndClip);
		ns.setBufferTime(2);

		ns.onMetaData = function(m:Object):Void {
			Player.vidW = m.width; Player.vidH = m.height;
			if (Player.manifest != undefined && !isNaN(Player.manifest.durationSeconds) && Player.manifest.durationSeconds > 0) {
				Player.duration = Player.manifest.durationSeconds;
			} else {
				Player.duration = m.duration;
			}
			Player.layout();
			Player.applyPendingState();
			Player.fireEvent("loadedmetadata");
		};
		ns.onStatus = function(i:Object):Void {
			var c:String = i.code;
			if (Player.debugOn) { Player.msg.text = c + "\nloaded=" + Player.ns.bytesLoaded + " total=" + Player.ns.bytesTotal + "\nt=" + Player.ns.time; Player.msg._visible = true; }
			if (c == "NetStream.Play.Stop") {
				Player.onEnd();
			} else if (c == "NetStream.Play.StreamNotFound" || c == "NetStream.Play.Failed" || c == "NetStream.Play.FileStructureInvalid" || c == "NetStream.Play.NoSupportedTrackFound") {
				Player.showError(c);
			} else if (c == "NetStream.Play.Start") {
				Player.buffering = true;
				Player.ended = false;
			} else if (c == "NetStream.Buffer.Empty") {
				Player.buffering = true;
			} else if (c == "NetStream.Buffer.Full" || c == "NetStream.Buffer.Flush") {
				Player.buffering = false;
				Player.applyPendingState();
			}
		};
		vid.attachVideo(ns);
		if (!isWiiPlatform) vid.smoothing = true;

		if (!noControls) {
			vidHit.onPress = function():Void { Player.togglePlay(); };
			PlayerUI.buildUI();
		} else {
			bigPlay._visible = false;
		}

		if (!noControls) {
			var ml:Object = new Object();
			ml.onMouseDown = function():Void {
				if (Player.menu._visible
					&& !Player.menu.hitTest(Player.base._xmouse, Player.base._ymouse, true)
					&& !Player.gearBtn.hitTest(Player.base._xmouse, Player.base._ymouse, true)) Player.menu._visible = false;
			};
			Mouse.addListener(ml);

			var kl:Object = new Object();
			kl.onKeyDown = function():Void {
				var code:Number = Key.getCode();
				if (code == Key.SPACE) {
					Player.togglePlay();
				} else if (code == Key.LEFT) {
					Player.doSeek(Math.max(0, Player.curTime() - 5));
				} else if (code == Key.RIGHT) {
					Player.doSeek(Math.min(Player.duration, Player.curTime() + 5));
				} else if (code == Key.UP) {
					Player.volume = Math.max(0, Math.min(1, Player.volume + 0.1));
					Player.muted = false; Player.applyVol();
				} else if (code == Key.DOWN) {
					Player.volume = Math.max(0, Math.min(1, Player.volume - 0.1));
					Player.muted = false; Player.applyVol();
				} else if (code == 77) {
					Player.muted = !Player.muted; Player.applyVol();
				} else if (code == 70) {
					Stage["displayState"] = (Stage["displayState"] == "fullScreen") ? "normal" : "fullScreen";
					Player.checkFS();
				}
			};
			Key.addListener(kl);
		}

		var sl:Object = new Object();
		sl.onResize = function():Void { Player.layout(); };
		sl.onFullScreen = function(b:Boolean):Void { Player.checkFS(); };
		Stage.addListener(sl);

		ui.onEnterFrame = function():Void { Player.tick(); };

		applyVol();
		if (!noControls) {
			drawVol();
			rebuildMenu();
			menu._visible = false;
			updatePlayIcon();
		}
		layout();

		PlayerHost.setupAPI();
		PlayerHost.setupHostAPI();

		pendingSeek = 0;
		pendingPlaying = autoplay;

		var hostWait:Boolean = (host != undefined && fv("videopath") == undefined
			&& (String(fv("hostwait")) == "1" || String(host["cc_auto_caps"]) == "1"));
		if (!hostWait) beginPlayback(videoPath);
	}

	static function beginPlayback(path:String):Void {
		var pl:String = path.toLowerCase();
		if (pl.length >= 4 && pl.substr(pl.length - 4) == ".xml") {
			loadManifest(resolvePath(path));
		} else {
			startDirectPlayback(resolvePath(path));
		}
	}

	static function showError(code:String):Void {
		msg.text = "Unable to load video:\n" + ((curUrl != "") ? curUrl : videoPath);
		msg._visible = true;
		buffering = false;
		PlayerHost.fireHost("onErrorWithData", {errorCode:100, description:code});
	}

	static function rebuildMenu():Void {
		if (noControls) return;
		var wasVisible:Boolean = (menu != undefined) ? menu._visible : false;
		if (menu != undefined) menu.removeMovieClip();
		menu = base.createEmptyMovieClip("menu", 200);

		var rows:Array = ["loop"];
		if (renditions.length >= 2) rows.push("quality");
		if (subtitleTracks.length >= 1) rows.push("subs");

		var rh:Number = MH;
		var totalH:Number = rh * rows.length;

		menu.createEmptyMovieClip("bg", 1);
		rr(menu.bg, -1, -1, MW + 2, totalH + 2, 13, C.accent, 45);
		rr(menu.bg, 0, 0, MW, totalH, 12, C.bar);

		for (var i:Number = 0; i < rows.length; i++) {
			var row = menu.createEmptyMovieClip("row" + i, 10 + i);
			row._y = i * rh;
			row.createEmptyMovieClip("hit", 1);
			rr(row.hit, 0, 0, MW, rh, 0, 0xFFFFFF, 0);

			if (rows[i] == "loop") {
				lbl(row, "t", 2, 14, 15, 110, "Loop", 11, C.text, "left");
				row.createEmptyMovieClip("sw", 3);
				row.sw._x = MW - 52; row.sw._y = 14;
				PlayerUI.drawSwitchOn(row.sw, loopOn);
				row.onPress = function():Void {
					Player.loopOn = !Player.loopOn;
					PlayerUI.drawSwitchOn(this.sw, Player.loopOn);
				};
			} else if (rows[i] == "quality") {
				lbl(row, "t", 2, 14, 15, 70, "Quality", 11, C.text, "left");
				lbl(row, "v", 3, 0, 15, MW - 28, (curRendition != undefined) ? curRendition.label : "", 11, C.accentL, "right");
				row.onPress = function():Void { Player.cycleQuality(); };
			} else if (rows[i] == "subs") {
				lbl(row, "t", 2, 14, 15, 70, "Subtitles", 11, C.text, "left");
				var curLbl:String = (curSubtitleIdx >= 0 && curSubtitleIdx < subtitleTracks.length) ? subtitleTracks[curSubtitleIdx].label : "Off";
				lbl(row, "v", 3, 0, 15, MW - 28, curLbl, 11, C.accentL, "right");
				row.onPress = function():Void { Player.cycleSubtitle(); };
			}
		}
		menu._x = sw() - 12 - MW;
		menu._y = sh() - BAR_H - 8 - totalH;
		if (menu._visible == undefined) {
			menu._visible = false;
		}
	}

	static function cycleQuality():Void {
		if (renditions.length < 2) return;
		var idx:Number = 0;
		for (var i:Number = 0; i < renditions.length; i++) if (renditions[i] == curRendition) { idx = i; break; }
		idx = (idx + 1) % renditions.length;
		switchToRendition(renditions[idx]);
	}
	static function switchToRendition(rend:Object):Void {
		var t:Number = curTime();
		var wasPlaying:Boolean = playing;
		pendingSeek = t;
		pendingPlaying = wasPlaying;
		playRendition(rend);
		rebuildMenu();
	}

	static function cycleSubtitle():Void {
		var n:Number = subtitleTracks.length;
		curSubtitleIdx = curSubtitleIdx + 1;
		if (curSubtitleIdx >= n) curSubtitleIdx = -1;
		if (curSubtitleIdx >= 0) {
			selectSubtitle(curSubtitleIdx);
		} else {
			subCues = [];
			if (subClip != undefined) subClip._visible = false;
		}
		fireEvent("subtitlechange");
		rebuildMenu();
	}

	static function loadManifest(url:String):Void {
		var xml:XML = new XML();
		xml.ignoreWhite = true;
		xml.onLoad = function(success:Boolean):Void {
			if (!success) {
				Player.msg.text = "Unable to load manifest:\n" + Player.videoPath;
				Player.msg._visible = true;
				return;
			}
			PlayerParser.parseManifest(this);
		};
		xml.load(url);
	}

	static function wiiSafe(r:Object):Boolean {
		var c:String = String(r.container).toLowerCase();
		var v:String = String(r.videoCodec).toLowerCase();
		var u:String = String(r.url).toLowerCase();
		if (c == "undefined") c = "";
		if (v == "undefined") v = "";
		if (c == "webm" || c == "mp4" || c == "m4v" || c == "mov" || c == "mkv") return false;
		if (v == "vp6" || v == "vp6f" || v == "vp8" || v == "vp9" || v == "h264" || v == "avc" || v == "avc1" || v == "hevc" || v == "av1") return false;
		return (c == "flv" || c == "" || u.indexOf(".flv") >= 0);
	}

	static function pickRendition():Void {
		if (renditions.length == 0) {
			startDirectPlayback(resolvePath(videoPath));
			return;
		}
		var chosen:Object = null;

		if (isWiiPlatform) {
			if (nativeVideo) {
				for (var i:Number = 0; i < renditions.length; i++) {
					if (renditions[i].container == "webm" || renditions[i].videoCodec == "vp8") { chosen = renditions[i]; break; }
				}
			}
			if (chosen == null) {
				var best:Object = null;
				var low:Object = null;
				var bestB:Number = -1;
				var lowB:Number = 0;
				for (var w:Number = 0; w < renditions.length; w++) {
					var wr:Object = renditions[w];
					if (!wiiSafe(wr)) continue;
					var wb:Number = (isNaN(wr.videoBitrateKbps) || wr.videoBitrateKbps <= 0) ? 0 : wr.videoBitrateKbps;
					if (wb <= wiiMaxKbps && wb > bestB) { best = wr; bestB = wb; }
					if (low == null || wb < lowB) { low = wr; lowB = wb; }
				}
				chosen = (best != null) ? best : low;
			}
			if (chosen == null) chosen = renditions[0];
			playRendition(chosen);
			return;
		}

		if (supportsFlashH264) {
			for (var j:Number = 0; j < renditions.length; j++) {
				if (renditions[j].videoCodec == "h264") { chosen = renditions[j]; break; }
			}
		}
		if (chosen == null && manifest.defaultRendition != "") {
			for (var k:Number = 0; k < renditions.length; k++) {
				if (renditions[k].id == manifest.defaultRendition) { chosen = renditions[k]; break; }
			}
		}
		if (chosen == null) {
			for (var m:Number = 0; m < renditions.length; m++) {
				var r = renditions[m];
				if (r.container == "webm" || r.videoCodec == "h264") continue;
				if (chosen == null || r.videoBitrateKbps > chosen.videoBitrateKbps) chosen = r;
			}
		}
		if (chosen == null) chosen = renditions[0];
		playRendition(chosen);
	}

	static function playRendition(rend:Object):Void {
		curRendition = rend;
		if (isWiiPlatform && nativeVideo && (rend.container == "webm" || rend.videoCodec == "vp8")) {
			startWiiVideoPlayback(rend.url);
		} else {
			startDirectPlayback(resolvePath(rend.url));
		}
		fireEvent("qualitychange");
	}

	static function startDirectPlayback(url:String):Void {
		if (usingWiiVideo) {
			try { vid.stop(); vid.close(); } catch (e0) {}
		}
		usingWiiVideo = false;
		curUrl = url;
		msg._visible = false;
		if (hasPlayed) {
			try { ns.close(); } catch (e1) {}
			try { vid.clear(); } catch (e2) {}
		}
		hasPlayed = true;
		buffering = true;
		ns.play(url);
		ns.pause(true);
		ns.seek(0);
		ns.setBufferTime(isWiiPlatform ? 3 : 5);
		startGate = true;
	}

	static function checkStartGate():Void {
		if (!startGate) return;
		var bl:Number = ns.bytesLoaded;
		var bt:Number = ns.bytesTotal;
		if (isNaN(bl) || bl <= 0) return;
		var pct:Number = (bt > 0) ? (bl / bt) * 100 : 100;
		if (pct >= 10 && (bl >= 65536 || bl >= bt)) {
			startGate = false;
			if (playing || pendingPlaying) ns.pause(false);
		}
	}

	static function restart():Void {
		pendingSeek = 0;
		pendingPlaying = true;
		playing = true; started = true; ended = false;
		updatePlayIcon();
		startDirectPlayback(curUrl);
	}

	static function startWiiVideoPlayback(url:String):Void {
		Wii.startPlayback(url, Player);
	}

	static function applyPendingState():Void {
		if (isNaN(pendingSeek)) return;
		if (pendingSeek > 0.5) doSeek(pendingSeek);
		if (usingWiiVideo && !pendingPlaying) setPauseState(true);
		playing = pendingPlaying;
		started = started || pendingPlaying;
		updatePlayIcon();
		pendingSeek = NaN;
	}

	static function curTime():Number {
		if (usingWiiVideo) {
			try { return Number(vid.time()) / 1000; } catch (e) { return 0; }
		}
		return ns.time;
	}
	static function setPauseState(p:Boolean):Void {
		if (usingWiiVideo) {
			try { if (p) vid.pause(); else vid.resume(); } catch (e) {}
		} else {
			ns.pause(p);
		}
	}
	static function doSeek(sec:Number):Void {
		if (isNaN(sec)) return;
		if (usingWiiVideo) {
			try { vid.seek(sec * 1000); } catch (e) {}
		} else {
			ns.seek(sec);
		}
	}
	static function bytesLoadedFrac():Number {
		if (usingWiiVideo) {
			try {
				var bt:Number = Number(vid.bytesTotal());
				if (bt > 0) return Number(vid.bytesLoaded()) / bt;
			} catch (e) {}
			return 1;
		}
		return (ns.bytesTotal > 0) ? ns.bytesLoaded / ns.bytesTotal : 0;
	}

	static function buildSubtitleDisplay():Void {
		subClip = base.createEmptyMovieClip("subClip", 50);
		subClip.createTextField("txt", 1, 0, 0, 400, 22);
		var t = subClip.txt;
		t.selectable = false; t.multiline = true; t.wordWrap = true;
		t.autoSize = "center";
		t.background = true; t.backgroundColor = 0x000000; t.border = false;
		var f:TextFormat = new TextFormat();
		f.font = FONT; f.size = 14; f.color = 0xFFFFFF; f.align = "center";
		t.setNewTextFormat(f);
		subClip._visible = false;
	}

	static function selectSubtitle(idx:Number):Void {
		if (idx < 0 || idx >= subtitleTracks.length) return;
		curSubtitleIdx = idx;
		var track:Object = subtitleTracks[idx];
		if (track.cues != null) {
			subCues = track.cues;
			return;
		}
		var fmtName:String = (track.format != undefined) ? String(track.format).toLowerCase() : "";
		if (fmtName == "") {
			var u:String = track.url.toLowerCase();
			if (u.length >= 4 && u.substr(u.length - 4) == ".vtt") fmtName = "vtt";
			else if (u.length >= 4 && u.substr(u.length - 4) == ".srt") fmtName = "srt";
			else if (u.length >= 4 && u.substr(u.length - 4) == ".xml") fmtName = "ttxml";
		}
		if (fmtName == "ttxml") {
			var xml:XML = new XML();
			xml.ignoreWhite = true;
			xml.onLoad = function(success:Boolean):Void {
				if (!success) return;
				var cues:Array = PlayerParser.parseTimedTextXML(this);
				track.cues = cues;
				if (Player.curSubtitleIdx == idx) Player.subCues = cues;
			};
			xml.load(resolvePath(track.url));
		} else {
			var lv:LoadVars = new LoadVars();
			lv.onData = function(src:String):Void {
				if (src == undefined) return;
				var cues:Array = PlayerParser.parseCueBlocks(src);
				track.cues = cues;
				if (Player.curSubtitleIdx == idx) Player.subCues = cues;
			};
			lv.load(resolvePath(track.url));
		}
	}

	static function updateSubtitles():Void {
		if (subClip == undefined) return;
		if (curSubtitleIdx < 0 || subCues.length == 0) { subClip._visible = false; return; }
		var t:Number = curTime();
		var active:Object = null;
		for (var i:Number = 0; i < subCues.length; i++) {
			if (t >= subCues[i].start && t <= subCues[i].end) { active = subCues[i]; break; }
		}
		if (active != null) {
			subClip.txt.text = active.text;
			subClip._visible = true;
		} else {
			subClip._visible = false;
		}
	}

	static function buildPreviewClip():Void {
		previewClip.createEmptyMovieClip("thumbBg", 1);
		previewClip.createEmptyMovieClip("img", 2);
		previewClip.createEmptyMovieClip("maskMc", 3);
		previewClip.createTextField("lbl", 4, 0, 0, 80, 16);
		var t = previewClip.lbl;
		t.selectable = false;
		var tf:TextFormat = new TextFormat();
		tf.font = FONT; tf.size = 10; tf.color = C.text; tf.align = "center";
		t.setNewTextFormat(tf);
		previewClip.img._visible = false;
		previewClip._visible = false;
	}
	static function setupPreview():Void {
		if (preview == undefined) return;
		previewClip.maskMc.clear();
		rr(previewClip.maskMc, 0, 0, preview.tileWidth, preview.tileHeight, 4, 0xFFFFFF);
		previewClip.img.setMask(previewClip.maskMc);
		previewClip.thumbBg.clear();
		rr(previewClip.thumbBg, -2, -2, preview.tileWidth + 4, preview.tileHeight + 4, 6, C.bar);
		var mcl:MovieClipLoader = new MovieClipLoader();
		mcl.loadClip(resolvePath(preview.spriteSheetUrl), previewClip.img);
	}
	static function showPreviewAt(px:Number, time:Number):Void {
		var hasThumb:Boolean = (preview != undefined && preview.spriteSheetUrl != "");
		var tw:Number = hasThumb ? preview.tileWidth : 60;
		var th:Number = hasThumb ? preview.tileHeight : 0;
		if (hasThumb) {
			var idx:Number = Math.floor(time / preview.intervalSeconds);
			var maxIdx:Number = preview.columns * preview.rows - 1;
			idx = Math.max(0, Math.min(maxIdx, idx));
			var col:Number = idx % preview.columns;
			var row:Number = Math.floor(idx / preview.columns);
			previewClip.img._x = -col * preview.tileWidth;
			previewClip.img._y = -row * preview.tileHeight;
			previewClip.img._visible = true;
			previewClip.thumbBg._visible = true;
		} else {
			previewClip.img._visible = false;
			previewClip.thumbBg._visible = false;
		}
		previewClip.lbl._y = th + (hasThumb ? 2 : 0);
		previewClip.lbl._width = tw;
		previewClip.lbl.text = fmt(time);
		var px2:Number = prog._x + px - tw / 2;
		px2 = Math.max(4, Math.min(sw() - tw - 4, px2));
		previewClip._x = px2;
		previewClip._y = ui._y - th - 24;
		previewClip._visible = true;
	}
	static function hidePreview():Void {
		if (previewClip != undefined) previewClip._visible = false;
	}

	static function fireEvent(type:String):Void {
		if (!apiMode) return;
		try {
			if (flash.external.ExternalInterface.available) flash.external.ExternalInterface.call("onPurplePlayerEvent", type, videoPath);
		} catch (e) {}
	}

	static function onEnd():Void {
		if (duration > 0 && curTime() < duration - 1) return;
		buffering = false;
		fireEvent("ended");
		if (loopOn) {
			if (usingWiiVideo) {
				try { vid.seek(0); } catch (e) {}
				loopInterval = _global.setInterval(function():Void {
					_global.clearInterval(Player.loopInterval);
					try { Player.vid.resume(); } catch (e2) {}
					Player.playing = true; Player.started = true; Player.ended = false;
					Player.updatePlayIcon();
				}, 40);
			} else if (isWiiPlatform) {
				restart();
			} else {
				ns.seek(0);
				loopInterval = _global.setInterval(function():Void {
					_global.clearInterval(Player.loopInterval);
					Player.ns.pause(false);
					Player.playing = true; Player.started = true; Player.ended = false;
					Player.updatePlayIcon();
				}, 40);
			}
		} else {
			playing = false;
			ended = true;
			setPauseState(true);
			if (usingWiiVideo || !isWiiPlatform) doSeek(0);
			updatePlayIcon();
		}
	}

	static function updSeek():Void {
		var p:Number = Math.max(0, Math.min(1, prog._xmouse / progW));
		var bl:Number = bytesLoadedFrac();
		seekTime = Math.min(p, bl) * duration;
	}
	static function drawProg():Void {
		var g = prog.g;
		g.clear();
		var bl:Number = bytesLoadedFrac();
		var t:Number = seeking ? seekTime : curTime();
		var p:Number = (duration > 0) ? Math.max(0, Math.min(1, t / duration)) : 0;
		rr(g, 0, 19, progW, 6, 3, C.track);
		rr(g, 0, 19, progW * bl, 6, 3, C.buf);
		rr(g, 0, 19, progW * p, 6, 3, C.accent);
		for (var ci:Number = 0; ci < chapters.length; ci++) {
			if (duration <= 0) break;
			var cx:Number = Math.max(0, Math.min(progW, (chapters[ci].start / duration) * progW));
			rr(g, cx - 1, 17, 2, 10, 0, C.bg, 70);
		}
		g.beginFill(C.accentL);
		circle(g, progW * p, 22, (prog.over || seeking) ? 7 : 5);
		g.endFill();
	}
	static function setVolMouse():Void {
		volume = Math.max(0, Math.min(1, vs._xmouse / VW));
		muted = false;
		applyVol();
	}
	static function drawVol():Void {
		var g = vs.g;
		g.clear();
		var v:Number = muted ? 0 : volume;
		rr(g, 0, 20, VW, 4, 2, C.track);
		rr(g, 0, 20, VW * v, 4, 2, C.accent);
		g.beginFill(C.accentL); circle(g, VW * v, 22, 5); g.endFill();
	}
	static function applyVol():Void {
		if (usingWiiVideo) {
			try { if (typeof(vid.setVolume) == "function") vid.setVolume(muted ? 0 : Math.round(volume * 100)); } catch (e) {}
		} else {
			snd.setVolume(muted ? 0 : Math.round(volume * 100));
		}
		if (!noControls && volBtn != undefined) volBtn.redraw();
		if (!noControls && vs != undefined) drawVol();
	}
	static function updatePlayIcon():Void {
		if (!noControls && playBtn != undefined) {
			playBtn.drawFn = playing ? PlayerUI.icPause : PlayerUI.icPlay;
			playBtn.redraw();
		}
		if (bigPlay != undefined) bigPlay._visible = (!noControls) && (!started || ended);
	}
	static function togglePlay():Void {
		if (ended && isWiiPlatform && !usingWiiVideo) { restart(); fireEvent("play"); return; }
		playing = !playing;
		if (playing) { started = true; ended = false; }
		setPauseState(!playing);
		updatePlayIcon();
		fireEvent(playing ? "play" : "pause");
	}

	static function checkFS():Void {
		var fs:Boolean = (Stage["displayState"] == "fullScreen");
		if (fs != isFS) {
			isFS = fs;
			if (!noControls && fsBtn != undefined) fsBtn.redraw();
			layout();
		}
	}
	static function tick():Void {
		checkStartGate();
		checkFS();
		updateSubtitles();
		if (vidW <= 0 && hasPlayed) {
			var vw0:Number = Number(vid.width);
			var vh0:Number = Number(vid.height);
			if (vw0 > 0 && vh0 > 0) { vidW = vw0; vidH = vh0; layout(); }
		}
		updateHostState();
		if (noControls) return;
		var t:Number = seeking ? seekTime : curTime();
		tCur.text = fmt(t);
		tRem.text = "-" + fmt(Math.max(0, duration - t));
		drawProg();
		if (prog.over || seeking) {
			var hp:Number = Math.max(0, Math.min(progW, prog._xmouse));
			var ht:Number = (progW > 0 && duration > 0) ? (hp / progW) * duration : 0;
			showPreviewAt(hp, ht);
		} else {
			hidePreview();
		}
	}

	static function layout():Void {
		var W:Number = sw();
		var H:Number = sh();
		var barH:Number = noControls ? 0 : BAR_H;
		var availH:Number = H - barH;

		var vw:Number = W;
		var vh:Number = availH;
		if (vidW > 0 && vidH > 0) {
			var s:Number = Math.min(W / vidW, availH / vidH);
			vw = vidW * s; vh = vidH * s;
		}
		var tgt = (vidMc != undefined) ? vidMc : vid;
		tgt._width = vw; tgt._height = vh;
		tgt._x = (W - vw) / 2; tgt._y = (availH - vh) / 2;

		vidHit.clear(); rr(vidHit, 0, 0, W, availH, 0, 0xFFFFFF, 0);
		bigPlay._x = W / 2; bigPlay._y = availH / 2;
		msg._x = (W - 320) / 2; msg._y = availH / 2 - 20;

		if (subClip != undefined) {
			subClip._x = (W - 400) / 2;
			subClip._y = availH - 70;
		}

		if (noControls) return;

		ui._y = H - BAR_H;
		ui.bg.clear();
		rr(ui.bg, 0, 0, W, BAR_H, 0, C.bar);
		rr(ui.bg, 0, 0, W, 1, 0, C.accent, 35);

		playBtn._x = 24; playBtn._y = 22;
		volBtn._x = 62;  volBtn._y = 22;
		vs._x = 82;
		tCur._x = 156;
		prog._x = 208;
		progW = Math.max(40, W - 148 - 208);
		prog.hit.clear(); rr(prog.hit, -6, 8, progW + 12, 28, 0, 0xFFFFFF, 0);
		tRem._x = W - 142;
		gearBtn._x = W - 66; gearBtn._y = 22;
		fsBtn._x = W - 28;   fsBtn._y = 22;

		if (menu != undefined) {
			menu._x = W - 12 - MW;
			menu._y = H - BAR_H - 8 - menu.bg._height;
		}
	}

	static function computeState():Number {
		if (ended) return 0;
		if (!hasPlayed) return -1;
		if (buffering && curTime() > 0.3) buffering = false;
		if (buffering && playing) return 3;
		if (playing) return 1;
		return 2;
	}
	static function updateHostState():Void {
		if (hostListeners.length == 0) return;
		var st:Number = computeState();
		if (st != lastHostState) {
			lastHostState = st;
			PlayerHost.fireHost("onStateChange", st);
		}
	}
}
