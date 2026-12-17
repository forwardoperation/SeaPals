import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Evaluate the actual JSX without the bundler's CSS-module loader. No component
// behavior is mocked: the returned React elements retain their real handlers.
const filename = fileURLToPath(new URL("./LivingReefControls.jsx", import.meta.url));
const source = readFileSync(filename, "utf8").replace(
  'import styles from "./LivingReefControls.module.css";',
  "const styles = new Proxy({}, { get: (_, name) => name });",
);
const jiti = createJiti(import.meta.url, { fsCache: false, jsx: { runtime: "automatic" } });
const { default: Controls, ReefSceneOptions } = jiti.evalModule(source, { filename, forceTranspile: true, async: false });

function elements(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(elements);
  return [node, ...elements(node.props?.children)];
}
function render(props = {}) {
  return elements(ReefSceneOptions({ arena: "reef", sceneStatus: "ready", ...props }));
}
const view = tree => tree.find(node => node.type === "select" && node.props["aria-label"] === "View");

test("reef offers a named View selector with top-down default and two explicit choices", () => {
  const control = view(render());
  assert.equal(control.props.value, "top-down");
  assert.deepEqual(elements(control).filter(node => node.type === "option").map(node => [node.props.value, node.props.children]), [
    ["top-down", "Top-down"], ["platform", "Reef platform"],
  ]);
  assert.equal(view(render({ cameraView: "platform" })).props.value, "platform");
  assert.equal(view(render({ cameraView: "surface" })).props.value, "top-down");
});

test("changing the view calls only the visual preference handler", () => {
  const changes = [];
  const tree = render({ onViewChange: value => changes.push(value), onToggleCards: () => assert.fail("Unexpected card toggle"), onExit: () => assert.fail("Unexpected exit") });
  view(tree).props.onChange({ target: { value: "platform" } });
  view(tree).props.onChange({ target: { value: "top-down" } });
  assert.deepEqual(changes, ["platform", "top-down"]);
});

test("other arenas retain arena controls without an unavailable platform choice", () => {
  for (const arena of ["open-ocean", "deep"]) {
    const tree = render({ arena, cameraView: "platform" });
    assert.equal(view(tree), undefined);
    const selectors = tree.filter(node => node.type === "select");
    assert.equal(selectors.length, 1);
    assert.equal(selectors[0].props.value, arena);
  }
});

test("scene options preserve scene readiness and the show-cards action", () => {
  const loading = render({ sceneStatus: "loading" });
  assert.equal(loading.find(node => node.type === "button").props.disabled, true);
  assert.ok(loading.some(node => node.props?.role === "status"));
  const actions = [];
  const exploring = render({ cardsHidden: true, cameraView: "platform", onToggleCards: () => actions.push("cards"), onExit: () => actions.push("exit") });
  assert.equal(view(exploring).props.value, "platform");
  const showCards = exploring.find(node => node.props?.["aria-label"] === "Show cards");
  assert.equal(showCards.props.disabled, false);
  assert.equal(showCards.props["aria-pressed"], true);
  assert.equal(showCards.props["aria-controls"], "seapals-game-interface");
  showCards.props.onClick();
  assert.deepEqual(actions, ["cards"]);
});

test("the closed divider control is a camera button without a gameplay overlay", () => {
  const html = renderToStaticMarkup(createElement(Controls, { arena: "reef", sceneStatus: "ready" }));
  assert.match(html, /aria-label="Camera and scene options"/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /<select|role="dialog"|class="overlay"/);
});

test("hidden cards keep explicit Show cards and Back outside the inert game", () => {
  const html = renderToStaticMarkup(createElement(Controls, { arena: "reef", cardsHidden: true, sceneStatus: "ready" }));
  assert.match(html, /aria-label="Exit simulator"/);
  assert.match(html, /aria-controls="seapals-game-interface">Show cards/);
  assert.doesNotMatch(html, /inert|aria-hidden="true"[^>]*>Show cards/);
});
