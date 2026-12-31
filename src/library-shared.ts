export type LibraryGame = {
  element: HTMLElement;
  activate(): void;
  deactivate(): void;
};

export type GameConfig = {
  mode: string;
  title: string;
  eyebrow: string;
  instructions: string;
};

export function readLibraryBest(key: string): number {
  try {
    const best = Number(window.localStorage.getItem(key));
    return Number.isSafeInteger(best) && best > 0 ? best : 0;
  } catch {
    return 0;
  }
}

export function saveLibraryBest(key: string, value: number): boolean {
  try {
    window.localStorage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  result.className = className;
  result.textContent = text;
  return result;
}

export function setupGame(config: GameConfig, onBack: () => void) {
  const element = node("section", `library-game ${config.mode}-library-game`);
  const header = node("header", "library-game-header");
  const heading = node("div", "");
  heading.append(
    node("p", "hub-eyebrow", config.eyebrow),
    node("h2", "library-game-title", config.title),
  );
  const back = node("button", "arcade-button", "← GAME LIBRARY");
  back.type = "button";
  back.addEventListener("click", onBack);
  header.append(heading, back);
  const canvas = node("canvas", "library-game-canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", `${config.title} game board`);
  const status = node("p", "library-game-status", config.instructions);
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const controls = node("div", "library-game-controls");
  element.append(header, canvas, status, controls);
  return { element, canvas, status, controls };
}
