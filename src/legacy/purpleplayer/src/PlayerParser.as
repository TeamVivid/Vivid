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

class PlayerParser {
	static function xmlText(node):String {
		if (node == undefined || node.firstChild == undefined) return "";
		return node.firstChild.nodeValue;
	}
	static function findChild(node, name:String) {
		if (node == undefined) return undefined;
		var kids = node.childNodes;
		if (kids == undefined) return undefined;
		for (var i:Number = 0; i < kids.length; i++) if (kids[i].nodeName == name) return kids[i];
		return undefined;
	}
	static function findChildren(node, name:String):Array {
		var out:Array = [];
		if (node == undefined) return out;
		var kids = node.childNodes;
		if (kids == undefined) return out;
		for (var i:Number = 0; i < kids.length; i++) if (kids[i].nodeName == name) out.push(kids[i]);
		return out;
	}

	static function parseManifest(xml:XML):Void {
		var root = xml.firstChild;
		if (root == undefined) {
			Player.msg.text = "Invalid PurpleManifest"; Player.msg._visible = true;
			return;
		}
		Player.manifest = {};
		Player.manifest.title = xmlText(findChild(root, "title"));
		Player.manifest.description = xmlText(findChild(root, "description"));
		Player.manifest.durationSeconds = Number(xmlText(findChild(root, "durationSeconds")));
		Player.manifest.poster = xmlText(findChild(root, "poster"));
		Player.manifest.defaultRendition = xmlText(findChild(root, "defaultRendition"));

		Player.renditions = [];
		var rList:Array = findChildren(findChild(root, "renditions"), "rendition");
		for (var i:Number = 0; i < rList.length; i++) {
			var r = rList[i];
			var rend:Object = {};
			rend.id = r.attributes.id;
			rend.label = (r.attributes.label != undefined) ? r.attributes.label : rend.id;
			rend.url = xmlText(findChild(r, "url"));
			rend.container = xmlText(findChild(r, "container"));
			rend.videoCodec = xmlText(findChild(r, "videoCodec"));
			rend.audioCodec = xmlText(findChild(r, "audioCodec"));
			rend.width = Number(xmlText(findChild(r, "width")));
			rend.height = Number(xmlText(findChild(r, "height")));
			rend.videoBitrateKbps = Number(xmlText(findChild(r, "videoBitrateKbps")));
			if (rend.url != "") Player.renditions.push(rend);
		}

		Player.chapters = [];
		var chList:Array = findChildren(findChild(root, "chapters"), "chapter");
		for (var c:Number = 0; c < chList.length; c++) {
			var cn = chList[c];
			var startS:Number = Number(cn.attributes.startSeconds);
			if (isNaN(startS)) continue;
			Player.chapters.push({start:startS, title:xmlText(cn)});
		}
		Player.chapters.sort(function(a, b):Number { return a.start - b.start; });

		Player.subtitleTracks = [];
		var subList:Array = findChildren(findChild(root, "subtitles"), "subtitle");
		for (var s:Number = 0; s < subList.length; s++) {
			var sn = subList[s];
			var track:Object = {};
			track.lang = sn.attributes.lang;
			track.label = (sn.attributes.label != undefined) ? sn.attributes.label : track.lang;
			track.format = sn.attributes.format;
			track.url = xmlText(findChild(sn, "url"));
			track.isDefault = (sn.attributes["default"] == "true");
			track.cues = null;
			if (track.url != "") Player.subtitleTracks.push(track);
		}

		Player.preview = null;
		var pn = findChild(root, "preview");
		if (pn != undefined) {
			var pv:Object = {};
			pv.spriteSheetUrl = xmlText(findChild(pn, "spriteSheetUrl"));
			pv.intervalSeconds = Number(xmlText(findChild(pn, "intervalSeconds"))); if (isNaN(pv.intervalSeconds) || pv.intervalSeconds <= 0) pv.intervalSeconds = 5;
			pv.tileWidth = Number(xmlText(findChild(pn, "tileWidth"))); if (isNaN(pv.tileWidth) || pv.tileWidth <= 0) pv.tileWidth = 160;
			pv.tileHeight = Number(xmlText(findChild(pn, "tileHeight"))); if (isNaN(pv.tileHeight) || pv.tileHeight <= 0) pv.tileHeight = 90;
			pv.columns = Number(xmlText(findChild(pn, "columns"))); if (isNaN(pv.columns) || pv.columns <= 0) pv.columns = 1;
			pv.rows = Number(xmlText(findChild(pn, "rows"))); if (isNaN(pv.rows) || pv.rows <= 0) pv.rows = 1;
			if (pv.spriteSheetUrl != "") { Player.preview = pv; Player.setupPreview(); }
		}

		if (!isNaN(Player.manifest.durationSeconds) && Player.manifest.durationSeconds > 0) Player.duration = Player.manifest.durationSeconds;

		var defSub:Number = -1;
		for (var di:Number = 0; di < Player.subtitleTracks.length; di++) if (Player.subtitleTracks[di].isDefault) { defSub = di; break; }
		if (defSub >= 0) Player.selectSubtitle(defSub);

		Player.rebuildMenu();
		Player.pickRendition();
		Player.fireEvent("manifestloaded");
	}

	static function timeToSec(t:String):Number {
		t = Player.trimStr(t);
		t = t.split(",").join(".");
		var parts:Array = t.split(":");
		var h:Number = 0, m:Number = 0, s:Number = 0;
		if (parts.length == 3) { h = Number(parts[0]); m = Number(parts[1]); s = Number(parts[2]); }
		else if (parts.length == 2) { m = Number(parts[0]); s = Number(parts[1]); }
		else { s = Number(parts[0]); }
		return h * 3600 + m * 60 + s;
	}

	static function parseCueBlocks(data:String):Array {
		var cues:Array = [];
		data = data.split("\r\n").join("\n").split("\r").join("\n");
		var blocks:Array = data.split("\n\n");
		for (var i:Number = 0; i < blocks.length; i++) {
			var lines:Array = blocks[i].split("\n");
			var li:Number = 0;
			if (lines.length == 0) continue;
			if (lines[0] != undefined && lines[0].indexOf("-->") == -1) li = 1;
			if (lines[li] == undefined || lines[li].indexOf("-->") == -1) continue;
			var times:Array = lines[li].split("-->");
			if (times.length < 2) continue;
			var endPart:String = Player.trimStr(times[1]).split(" ")[0];
			var start:Number = timeToSec(times[0]);
			var end:Number = timeToSec(endPart);
			var textLines:Array = lines.slice(li + 1);
			cues.push({start:start, end:end, text:textLines.join("\n")});
		}
		return cues;
	}

	static function decodeTimedText(s:String):String {
		s = s.split("&amp;").join("&");
		s = s.split("&lt;").join("<");
		s = s.split("&gt;").join(">");
		s = s.split("&#39;").join("'");
		s = s.split("&quot;").join("\"");
		return s;
	}

	static function parseTimedTextXML(xmlObj:XML):Array {
		var cues:Array = [];
		var root = xmlObj.firstChild;
		if (root == undefined) return cues;
		var kids = root.childNodes;
		for (var i:Number = 0; i < kids.length; i++) {
			var n = kids[i];
			if (n.nodeName != "text") continue;
			var st:Number = Number(n.attributes.start);
			var du:Number = Number(n.attributes.dur);
			if (isNaN(du)) du = 2;
			if (isNaN(st)) continue;
			cues.push({start:st, end:st + du, text:decodeTimedText(xmlText(n))});
		}
		return cues;
	}
}
