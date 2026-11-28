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

class PlayerUI {
	static function makeBtn(parent, name:String, depth:Number, drawFn:Function) {
		var b = parent.createEmptyMovieClip(name, depth);
		b.createEmptyMovieClip("hit", 1);
		Player.rr(b.hit, -16, -16, 32, 32, 16, 0xFFFFFF, 0);
		b.createEmptyMovieClip("ic", 2);
		b.drawFn = drawFn;
		b.over = false;
		b.redraw = function():Void {
			this.ic.clear();
			var bgc:Number = Player.C.bar;
			if (this.over) {
				bgc = Player.C.hover;
				this.ic.beginFill(Player.C.hover);
				Player.circle(this.ic, 0, 0, 16);
				this.ic.endFill();
			}
			this.drawFn(this.ic, this.over ? Player.C.accentL : Player.C.text, bgc);
		};
		b.onRollOver = function():Void { this.over = true; this.redraw(); };
		b.onRollOut = function():Void { this.over = false; this.redraw(); };
		b.onReleaseOutside = b.onRollOut;
		b.redraw();
		return b;
	}

	static function drawSwitchOn(sw, isOn:Boolean):Void {
		var g = sw;
		g.clear();
		Player.rr(g, 0, 0, 38, 20, 10, isOn ? Player.C.accent : Player.C.track);
		g.beginFill(0xFFFFFF); Player.circle(g, isOn ? 28 : 10, 10, 7); g.endFill();
	}

	static function buildUI():Void {
		Player.ui.createEmptyMovieClip("bg", 1);
		Player.playBtn = makeBtn(Player.ui, "playBtn", 2, PlayerUI.icPause);
		Player.volBtn = makeBtn(Player.ui, "volBtn", 3, PlayerUI.icVol);
		Player.gearBtn = makeBtn(Player.ui, "gearBtn", 4, PlayerUI.icGear);
		Player.fsBtn = makeBtn(Player.ui, "fsBtn", 5, PlayerUI.icFS);

		Player.tCur = Player.lbl(Player.ui, "tCur", 20, 0, 13, 46, "0:00", 11, Player.C.text, "left");
		Player.tRem = Player.lbl(Player.ui, "tRem", 21, 0, 13, 52, "-0:00", 11, Player.C.dim, "right");

		Player.prog = Player.ui.createEmptyMovieClip("prog", 10);
		Player.prog.createEmptyMovieClip("hit", 1);
		Player.prog.createEmptyMovieClip("g", 2);
		Player.prog.over = false;
		Player.prog.onRollOver = function():Void { this.over = true; };
		Player.prog.onRollOut = function():Void { this.over = false; Player.hidePreview(); };
		Player.prog.onPress = function():Void { Player.seeking = true; Player.updSeek(); };
		Player.prog.onMouseMove = function():Void { if (Player.seeking) Player.updSeek(); };
		Player.prog.onRelease = function():Void {
			if (Player.seeking) { Player.seeking = false; Player.doSeek(Player.seekTime); }
		};
		Player.prog.onReleaseOutside = Player.prog.onRelease;

		Player.vs = Player.ui.createEmptyMovieClip("vs", 12);
		Player.vs.createEmptyMovieClip("hit", 1);
		Player.rr(Player.vs.hit, -6, 8, Player.VW + 12, 28, 0, 0xFFFFFF, 0);
		Player.vs.createEmptyMovieClip("g", 2);
		Player.vs.drag = false;
		Player.vs.onPress = function():Void { this.drag = true; Player.setVolMouse(); };
		Player.vs.onMouseMove = function():Void { if (this.drag) Player.setVolMouse(); };
		Player.vs.onRelease = function():Void { this.drag = false; };
		Player.vs.onReleaseOutside = Player.vs.onRelease;

		Player.volBtn.onRelease = function():Void { Player.muted = !Player.muted; Player.applyVol(); };
		Player.playBtn.onRelease = function():Void { Player.togglePlay(); };
		Player.gearBtn.onRelease = function():Void { Player.menu._visible = !Player.menu._visible; };
		Player.fsBtn.onRelease = function():Void {
			Stage["displayState"] = (Stage["displayState"] == "fullScreen") ? "normal" : "fullScreen";
			Player.checkFS();
		};
	}

	static function icPlay(g, c:Number, bgc:Number):Void {
		g.beginFill(c);
		g.moveTo(-5, -8); g.lineTo(8, 0); g.lineTo(-5, 8); g.lineTo(-5, -8);
		g.endFill();
	}
	static function icPause(g, c:Number, bgc:Number):Void {
		Player.rr(g, -6, -7, 4, 14, 1.5, c);
		Player.rr(g, 2, -7, 4, 14, 1.5, c);
	}
	static function icVol(g, c:Number, bgc:Number):Void {
		g.beginFill(c);
		g.moveTo(-10, -3); g.lineTo(-6, -3); g.lineTo(-1, -8); g.lineTo(-1, 8); g.lineTo(-6, 3); g.lineTo(-10, 3); g.lineTo(-10, -3);
		g.endFill();
		g.lineStyle(2, c, 100, true, "normal", "round", "round");
		if (Player.muted || Player.volume == 0) {
			g.moveTo(3, -4); g.lineTo(10, 4);
			g.moveTo(10, -4); g.lineTo(3, 4);
		} else {
			g.moveTo(3, -3.5); g.curveTo(6, 0, 3, 3.5);
			if (Player.volume > 0.5) { g.moveTo(5.5, -7); g.curveTo(11, 0, 5.5, 7); }
		}
	}
	static function icGear(g, c:Number, bgc:Number):Void {
		var steps:Array = [[-0.50, 6.5], [-0.22, 9.5], [0.22, 9.5], [0.50, 6.5]];
		var n:Number = 8;
		var first:Boolean = true;
		g.beginFill(c);
		for (var i:Number = 0; i < n; i++) {
			for (var j:Number = 0; j < 4; j++) {
				var ang:Number = i * 2 * Math.PI / n + steps[j][0];
				var px:Number = Math.cos(ang) * steps[j][1];
				var py:Number = Math.sin(ang) * steps[j][1];
				if (first) { g.moveTo(px, py); first = false; } else g.lineTo(px, py);
			}
		}
		g.endFill();
		g.beginFill(bgc);
		Player.circle(g, 0, 0, 3.2);
		g.endFill();
	}
	static function icFS(g, c:Number, bgc:Number):Void {
		g.lineStyle(2, c, 100, true, "normal", "round", "round");
		if (!Player.isFS) {
			g.moveTo(-8, -3); g.lineTo(-8, -8); g.lineTo(-3, -8);
			g.moveTo(3, -8);  g.lineTo(8, -8);  g.lineTo(8, -3);
			g.moveTo(8, 3);   g.lineTo(8, 8);   g.lineTo(3, 8);
			g.moveTo(-3, 8);  g.lineTo(-8, 8);  g.lineTo(-8, 3);
		} else {
			g.moveTo(-8, -3); g.lineTo(-3, -3); g.lineTo(-3, -8);
			g.moveTo(8, -3);  g.lineTo(3, -3);  g.lineTo(3, -8);
			g.moveTo(8, 3);   g.lineTo(3, 3);   g.lineTo(3, 8);
			g.moveTo(-8, 3);  g.lineTo(-3, 3);  g.lineTo(-3, 8);
		}
	}
}
