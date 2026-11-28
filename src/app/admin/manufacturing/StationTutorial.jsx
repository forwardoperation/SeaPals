"use client";

import { useLayoutEffect, useRef, useState } from "react";
import StationTourPointer from "./StationTourPointer";

const steps = [
  { id: "product", view: "build", title: "Add a product", description: "Tap a product picture to add one to your print order. Tap it again for another copy, or change the quantity in your order." },
  { id: "send-order", view: "build", title: "Send your print order", description: "Check the quantities in your order, then tap Send to printers once. Open View job to follow its progress." },
  { id: "partial-entry", view: "build", title: "Replace a printed page", description: "Tap Partial prints when you need a particular page from a previous run. Your new print order stays here while you look." },
  { id: "partial-product", view: "partial", title: "Choose the original product", description: "Tap the product you need to reprint. Choose its saved run to get the same artwork and cards, including the original booster draw." },
  { id: "partial-side", view: "partial", title: "Pick the page and side", description: "Use the sheet preview and number to find the page. Select the front, back, or both sides as needed." },
  { id: "partial-send", view: "partial", title: "Send the replacement", description: "Check the number of selected sides and tap Send to printers. You can change the reason under More reprint options." },
  { id: "open-job", view: "queue", title: "Follow a print job", description: "Open Print jobs and tap a job to see its items and progress. Search by job number to find an older order." },
  { id: "alerts", view: "build", title: "Find printer problems", description: "The Alerts count shows what needs attention. Open it to see the affected jobs and printers." },
  { id: "alert-job", view: "alerts", title: "Open the affected job", description: "Tap the alert to see where printing stopped and which page to inspect." },
  { id: "continue", view: "job", title: "Continue after a jam", description: "Clear the issue and check the output tray and printer queue. If the page printed correctly, use Page printed · Continue. If it’s missing or damaged, choose Reprint this side." },
  { id: "ink", view: "printers", title: "Check ink and toner", description: "The gauge shows the last reported level for this supply. Look for the timestamp under the printer. If it says Last known, check the printer for a current reading." },
];

export default function StationTutorial({ children, renderExample }) {
  const [index, setIndex] = useState(null);
  const [useExample, setUseExample] = useState(false);
  const [target, setTarget] = useState(null);
  const live = useRef(null);
  const example = useRef(null);
  const returnTo = useRef(null);
  const step = steps[index];

  function open(event) {
    returnTo.current = { button: event.currentTarget, x: window.scrollX, y: window.scrollY };
    setIndex(0);
  }

  function close() {
    setIndex(null);
    setUseExample(false);
    setTarget(null);
  }

  useLayoutEffect(() => {
    if (!step) {
      const previous = returnTo.current;
      if (previous) {
        returnTo.current = null;
        const button = previous.button.isConnected ? previous.button : live.current.querySelector('[aria-haspopup="dialog"]');
        button?.focus({ preventScroll: true });
        window.scrollTo({ left: previous.x, top: previous.y, behavior: "instant" });
      }
      return;
    }

    const selector = `[data-tour="${step.id}"]:not(:disabled)`;
    function visibleControl(container) {
      return Array.from(container?.querySelectorAll(selector) ?? []).find(node => {
        for (let el = node; el && el !== container; el = el.parentElement) {
          if (el.hidden || getComputedStyle(el).display === "none") return false;
        }
        return true;
      });
    }
    function findTarget() {
      const current = visibleControl(live.current);
      setUseExample(!current);
      setTarget(current || visibleControl(example.current) || null);
    }
    findTarget();
    // The live queue may refresh, replace an element, or lose a job while the tour is open.
    const observer = new MutationObserver(findTarget);
    const options = { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "data-tour", "hidden"] };
    observer.observe(live.current, options);
    if (example.current) observer.observe(example.current, options);
    window.addEventListener("resize", findTarget);
    return () => { observer.disconnect(); window.removeEventListener("resize", findTarget); };
  }, [step, useExample]);

  return <>
    <div ref={live} hidden={Boolean(step && useExample)} inert={Boolean(step)}>{children(open)}</div>
    {step && useExample && <div ref={example} inert>{renderExample(step)}</div>}
    {step && <StationTourPointer target={target} title={step.title} description={step.description} isExample={useExample}
      index={index} total={steps.length} onBack={() => setIndex(Math.max(0, index - 1))}
      onNext={() => index + 1 === steps.length ? close() : setIndex(index + 1)} onClose={close} />}
  </>;
}
