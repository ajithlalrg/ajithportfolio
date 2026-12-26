// Shared by the GA init script (server) and the consent banner (client).
export const consentKey = "ga-consent";

// EEA + UK + Switzerland: analytics cookies start denied until the visitor allows them.
export const consentRegions = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT",
  "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO",
  "GB", "CH",
];

// Google applies that list by the country it sees. The page cannot see the country, only the device's time zone, so
// the banner goes by the zone: every "Europe/…" zone, and these parts of the same countries that keep another name.
// Whoever is asked starts denied too, wherever Google places them, so nothing is stored while the banner is still up.
const consentZones = [
  "Atlantic/Reykjavik", "Atlantic/Canary", "Atlantic/Madeira", "Atlantic/Azores", "Africa/Ceuta", "Asia/Nicosia",
  "Asia/Famagusta", "Arctic/Longyearbyen", "America/Guadeloupe", "America/Martinique", "America/Cayenne",
  "America/Marigot", "Indian/Reunion", "Indian/Mayotte",
];

/** Whether a visitor on this time zone is asked before analytics cookies are used. */
export const asksConsent = (zone: string) => zone.startsWith("Europe/") || consentZones.includes(zone);

/** The same test for this device, as script text: the set-up script runs outside the page's own code. */
export const asksConsentScript = `(function(){try{var z=Intl.DateTimeFormat().resolvedOptions().timeZone||"";return z.indexOf("Europe/")===0||${JSON.stringify(consentZones)}.indexOf(z)>-1}catch(e){return false}})()`;
