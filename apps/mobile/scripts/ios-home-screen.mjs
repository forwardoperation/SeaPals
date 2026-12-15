// Vision can split a heading across observations or miss text over artwork.
// Require the mode selector, navigation and one of the first lesson's labels.
export function isFirstLaunchHome(screenText) {
  const text = screenText.join(" ").toLowerCase().replace(/[^a-z0-9]/g, "");
  return text.includes("ranked")
    && text.includes("carddex")
    && (text.includes("buildyourfirstreef") || text.includes("startlesson"))
    && !text.includes("preparingyourreef");
}
