// A fresh installation must stop at the account screen. Vision may split
// the heading, input label or button across observations.
export function isFirstLaunchHome(screenText) {
  const text = screenText.join(" ").toLowerCase().replace(/[^a-z0-9]/g, "");
  return text.includes("welcometosearealm")
    && text.includes("emailaddress")
    && text.includes("sendcode")
    && !text.includes("carddex")
    && !text.includes("preparingyourreef");
}
