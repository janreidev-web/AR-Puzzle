/** Launch HandSnap web application. */

import "./style.css";
import { Game } from "./game";

const canvas = document.getElementById("game-canvas");
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error("Missing #game-canvas element");
}

const game = new Game(canvas);
game.start();
